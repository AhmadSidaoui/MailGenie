# MailGenie

An inbox analyzer for job seekers. It sorts job-application emails into **rejections**, **interviews**, **application received** and **not job related**, and shows them as an interactive, rotating 3D sphere. Each node is one email, colored by category.

**[Live demo →](https://ahmadsidaoui.github.io/MailGenie/)**

> **Demo mode only.** This repository runs entirely on a bundled sample inbox (`demoData.js`). It never connects to Gmail, has no sign-in or backend, and never reads or stores personal data.

## Features

- **Category sphere**: animated 3D node graph built from scratch on canvas (web) and Skia (mobile)
- **Filters**: toggle categories on and off, plus a highlight filter
- **Today and History views**: browse day by day or see everything at once
- **Detail panel**: sender, subject, snippet and the reason the email got its category
- **Keyboard shortcuts (web)**: ←/→ to step through emails, ↑/↓ to change day, Enter to remove from the board
- **Reset demo**: restores the sample inbox at any time

## How classification worked

The original version fetched emails through the Gmail API and classified each one with an LLM (Google Gemini). It used structured JSON output, so every email came back with a category and a one-sentence reason. This demo ships with emails that are already classified in that same format, so the full UI works without any account or API key.

## Project structure

```
client/   Web app: React + Vite, deployed to GitHub Pages
mobile/   Tablet/phone app: React Native + Expo, Skia, Reanimated
```

## Running it

**Web**

```bash
cd client
npm install
npm run dev
```

**Mobile**: see [`mobile/README.md`](mobile/README.md).

## Tech stack

React, Vite, React Native, Expo, Skia, Reanimated, Gesture Handler, GitHub Actions and GitHub Pages
