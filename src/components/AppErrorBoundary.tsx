import React from 'react';

interface State {
    error: Error | null;
}

/**
 * Last-resort boundary: an unexpected error shows a recovery screen instead of a white page.
 */
class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error('[EasyDash] Erreur inattendue :', error, info.componentStack);
    }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="min-h-screen bg-dark-bg text-content-primary flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-dark-surface border border-border rounded-2xl p-6 space-y-4 text-center">
                    <h1 className="text-lg font-bold">Une erreur inattendue est survenue</h1>
                    <p className="text-sm text-content-secondary">
                        Votre configuration est intacte. Rechargez la page ; si le problème persiste, signalez-le sur GitHub
                        en précisant le message ci-dessous.
                    </p>
                    <pre className="text-[11px] text-left bg-dark-card border border-border rounded-lg p-3 overflow-auto max-h-40 whitespace-pre-wrap break-words">
                        {this.state.error.message}
                    </pre>
                    <button
                        onClick={() => window.location.reload()}
                        className="w-full py-2.5 rounded-xl bg-jeedom-600 hover:bg-jeedom-500 text-white text-sm font-medium transition-colors"
                    >
                        Recharger
                    </button>
                </div>
            </div>
        );
    }
}

export default AppErrorBoundary;
