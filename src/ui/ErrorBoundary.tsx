import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; onReset: () => void };
type State = { error: Error | null };

/** Catches rendering errors in a page so the window shows a way back instead of going blank. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="startup-error" role="alert">
        <h1>Something went wrong on this page</h1>
        <p>{this.state.error.message}</p>
        <p>Your data is safe. Go back to the library and try again.</p>
        <button type="button" className="btn btn-primary" onClick={() => {
          this.setState({ error: null });
          this.props.onReset();
        }}>
          Back to the library
        </button>
      </div>
    );
  }
}
