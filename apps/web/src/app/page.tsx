import Link from "next/link";

export default function Page() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Solver</h1>
      <Link className="underline underline-offset-4" href="/echoes">
        View Echo bag
      </Link>
      <Link className="mt-3 block underline underline-offset-4" href="/builds">
        Compare builds
      </Link>
      <Link
        className="mt-3 block underline underline-offset-4"
        href="/app/squads"
      >
        Plan squads
      </Link>
    </>
  );
}
