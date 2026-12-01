import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error) { console.error(err); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-6">
        <div className="bg-white rounded-xl shadow border p-6 max-w-lg text-slate-800">
          <h2 className="font-bold text-lg mb-2">Ocurrió un error en la pantalla</h2>
          <p className="text-sm text-slate-600 mb-3">Tus datos guardados no se perdieron. Recarga para continuar.</p>
          <pre className="text-xs bg-slate-50 border rounded p-2 mb-4 whitespace-pre-wrap">{this.state.err.message}</pre>
          <button onClick={() => { this.setState({ err: null }); location.reload(); }} className="px-4 py-2 rounded-lg bg-blue-600 text-white font-semibold">Recargar</button>
        </div>
      </div>
    );
  }
}
