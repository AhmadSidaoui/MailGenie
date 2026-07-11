import { Component } from 'react';

export default class GraphErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Graph render error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <pre style={{ color: '#ef4444', padding: 20, whiteSpace: 'pre-wrap', fontSize: 12 }}>
          {String(this.state.error.stack || this.state.error)}
        </pre>
      );
    }
    return this.props.children;
  }
}
