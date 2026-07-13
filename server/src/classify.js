import { GoogleGenAI, Type } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export const CATEGORIES = {
  REJECTION: 'Rejection',
  INTERVIEW: 'Interview / acceptance',
  RECEIVED: 'Application received',
  NOT_JOB_RELATED: 'Not job related',
};

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    category: {
      type: Type.STRING,
      enum: Object.keys(CATEGORIES),
    },
    reason: {
      type: Type.STRING,
      description: 'One short sentence explaining the classification.',
    },
  },
  required: ['category', 'reason'],
};

const SYSTEM_INSTRUCTION = `You classify emails from a person's inbox into exactly one category:

- REJECTION: The email is from a company/recruiter/ATS informing the candidate their job application was rejected, they were not selected, or the position was filled by someone else.
- INTERVIEW: The email is related to a job application the person made and signals active forward progress — an interview invitation, an assessment/test request, a job offer, an acceptance, a request for more info, or a recruiter reaching out about a specific role.
- RECEIVED: The email is a plain automated acknowledgement that a job application was received or submitted (e.g. "we've received your application", "thank you for applying", a registration/profile-created confirmation) with no further signal of interview, offer, or rejection.
- NOT_JOB_RELATED: The email has nothing to do with a job application (newsletters, personal emails, promotions, receipts, generic LinkedIn network notifications not tied to an application, etc.)

Read the sender, subject, and body snippet, then pick the single best category. If a job-application email doesn't clearly fit REJECTION, prefer INTERVIEW over RECEIVED whenever there's any sign of forward progress or human interest — reserve RECEIVED for purely robotic "we got your application" acknowledgements.`;

function buildPrompt(email) {
  return `From: ${email.from}
Subject: ${email.subject}
Date: ${email.date}

Body:
${email.body || email.snippet || '(no content)'}`;
}

async function classifyOne(email, attempt = 1) {
  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: buildPrompt(email),
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const parsed = JSON.parse(response.text);
    const key = CATEGORIES[parsed.category] ? parsed.category : 'NOT_JOB_RELATED';

    return {
      ...email,
      category: key,
      categoryLabel: CATEGORIES[key],
      reason: parsed.reason || '',
    };
  } catch (err) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 1000));
      return classifyOne(email, attempt + 1);
    }
    return {
      ...email,
      category: 'UNKNOWN',
      categoryLabel: 'Could not classify',
      reason: `Classifier error: ${err.message}`,
    };
  }
}

// Classifies emails with limited concurrency to stay under Gemini rate limits.
export async function classifyEmails(emails, { concurrency = 3 } = {}) {
  const results = new Array(emails.length);
  let index = 0;

  async function worker() {
    while (index < emails.length) {
      const i = index++;
      results[i] = await classifyOne(emails[i]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, emails.length) }, worker)
  );

  return results;
}
