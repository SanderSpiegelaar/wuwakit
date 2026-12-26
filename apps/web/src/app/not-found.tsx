import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1 className="mb-4 text-xl font-medium">Page not found</h1>
      <Link className="underline underline-offset-4" href="/">
        Return to Solver
      </Link>
    </>
  );
}
