import { Link } from 'wouter';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-[60dvh] grid place-items-center">
      <div className="rounded-lg border bg-card p-8 max-w-md w-full text-center">
        <Compass className="size-9 mx-auto text-primary" />
        <h1 className="font-display text-2xl font-bold mt-3">Page not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">This address does not match any page in Ashraf Mansour.</p>
        <Link href="/report" className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" data-testid="link-not-found-home">Back to the monthly report</Link>
      </div>
    </div>
  );
}
