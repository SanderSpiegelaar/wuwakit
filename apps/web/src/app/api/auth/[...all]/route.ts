import { authHandler } from "@/lib/auth-server";

function handle(request: Request) {
  if (authHandler) {
    return request.method === "GET"
      ? authHandler.GET(request)
      : authHandler.POST(request);
  }

  // Local solver builds can run without a Convex deployment.
  if (new URL(request.url).pathname === "/api/auth/get-session") {
    return Response.json(null);
  }
  return Response.json({ message: "Sign-in is unavailable." }, { status: 503 });
}

export { handle as GET, handle as POST };
