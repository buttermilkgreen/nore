import React, { useState } from "react";
import { Lock } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiUrl, setAdminToken } from "@/lib/api";

interface AdminAuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAuthenticated: () => void;
}

export function AdminAuthDialog({
  open,
  onOpenChange,
  onAuthenticated,
}: AdminAuthDialogProps) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      setError("Please enter your admin token.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/auth/status"), {
        headers: { Authorization: `Bearer ${trimmed}` },
      });
      if (!res.ok) {
        setError(`Server returned HTTP ${res.status}.`);
        return;
      }
      const data = await res.json();
      if (data.authenticated) {
        setAdminToken(trimmed);
        setToken("");
        onOpenChange(false);
        onAuthenticated();
      } else {
        setError("Invalid admin token. Please check your ADMIN_TOKEN setting.");
      }
    } catch {
      setError("Unable to reach server to verify token.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-primary" />
            Admin Access Required
          </DialogTitle>
          <DialogDescription>
            This Shipsy instance has admin protection enabled. Enter your{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">ADMIN_TOKEN</code>{" "}
            to unlock settings and management actions for this browser session.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-token-input">Admin Token</Label>
            <Input
              id="admin-token-input"
              type="password"
              autoComplete="current-password"
              placeholder="Enter ADMIN_TOKEN..."
              value={token}
              onChange={(e) => {
                setToken(e.target.value);
                if (error) setError(null);
              }}
              autoFocus
            />
            {error && (
              <p className="text-xs text-destructive">{error}</p>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Verifying..." : "Unlock"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
