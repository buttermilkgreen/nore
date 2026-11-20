import React from "react";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getBasePath } from "@/lib/api";

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("Shipsy UI ErrorBoundary caught an error:", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    const base = getBasePath();
    window.location.href = base || "/";
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full bg-background text-foreground flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-border bg-card">
          <CardHeader className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
              Something went wrong
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              The dashboard encountered an unexpected error. Your vessel data and
              settings are safe—reloading the page usually clears this.
            </p>
            {this.state.errorMessage && (
              <pre className="rounded-md border border-border bg-muted/50 p-2.5 text-xs text-foreground overflow-x-auto whitespace-pre-wrap break-words">
                {this.state.errorMessage}
              </pre>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2 justify-end">
            <Button variant="outline" size="sm" onClick={this.handleGoHome} className="gap-1.5">
              <Home className="h-3.5 w-3.5" />
              Dashboard
            </Button>
            <Button size="sm" onClick={this.handleReload} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" />
              Reload Page
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }
}
