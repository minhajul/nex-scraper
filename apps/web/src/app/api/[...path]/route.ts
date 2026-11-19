import { NextRequest, NextResponse } from "next/server";
import { apiUrl, SESSION_COOKIE } from "@/lib/server";

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const pathname = path.join("/");
  if (
    !/^(search(?:\/ask)?|ask|chats(?:\/[a-f0-9-]+)?|uploads|auth\/(login|register|me|logout)|scrape(?:\/[a-f0-9-]+(?:\/(content|retry))?)?)$/.test(
      pathname,
    )
  ) {
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  }
  const signIn = pathname === "auth/login" || pathname === "auth/register";
  const bearer = request.headers.get("authorization");
  if (request.method !== "GET" && (signIn || !bearer)) {
    const origin = request.headers.get("origin");
    let sameOrigin = false;
    try {
      const protocol =
        process.env.COOKIE_SECURE === "true"
          ? "https:"
          : request.nextUrl.protocol;
      sameOrigin =
        !!origin &&
        new URL(origin).origin ===
          `${protocol}//${request.headers.get("host")}`;
    } catch {}
    if (!sameOrigin)
      return NextResponse.json(
        { message: "Invalid request origin" },
        { status: 403 },
      );
  }
  // File uploads stream through unchanged, keeping their multipart content type.
  const upload = pathname === "uploads";
  const body = request.method === "GET" ? undefined : upload ? request.body : await request.text();
  const headers = new Headers(
    upload
      ? { "Content-Type": request.headers.get("content-type") ?? "" }
      : body ? { "Content-Type": "application/json" } : undefined,
  );
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (bearer) headers.set("Authorization", bearer);
  else if (token) headers.set("Authorization", `Bearer ${token}`);
  let upstream: Response;
  try {
    upstream = await fetch(
      `${apiUrl()}/api/${pathname}${request.nextUrl.search}`,
      {
        method: request.method,
        headers,
        body: body || undefined,
        cache: "no-store",
        // Ask waits for Claude to read whole pages; the API's whole answer budget is 180s (ANSWER_BUDGET_MS).
        // Uploads send up to 10 files of 25 MB.
        signal: AbortSignal.timeout(
          pathname === "ask" || pathname === "search/ask" ? 200_000 : upload ? 120_000 : 40_000,
        ),
        redirect: "error",
        // Required by fetch to send a streamed request body.
        ...(upload ? { duplex: "half" } : {}),
      } as RequestInit,
    );
  } catch {
    return NextResponse.json(
      { message: "The API is unavailable. Please try again shortly." },
      { status: 502 },
    );
  }
  if (pathname === "auth/logout") {
    const response = new NextResponse(null, {
      status: upstream.ok || upstream.status === 401 ? 204 : upstream.status,
    });
    if (upstream.ok || upstream.status === 401)
      response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }
  // e.g. a deleted chat: nothing to parse.
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });
  let data;
  try {
    data = await upstream.json();
  } catch {
    return NextResponse.json(
      { message: "The API returned an unreadable response. Please try again." },
      { status: 502 },
    );
  }
  if (
    pathname.endsWith("/content") &&
    request.nextUrl.searchParams.get("download") === "1" &&
    upstream.ok
  ) {
    return new NextResponse(data.markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="scrape-${path[1]}.md"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const response = NextResponse.json(
    signIn && upstream.ok ? { user: data.user } : data,
    {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    },
  );
  if (signIn && upstream.ok) {
    response.cookies.set(SESSION_COOKIE, data.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      path: "/",
      maxAge: data.expiresIn,
    });
  }
  return response;
}

export { proxy as GET, proxy as POST, proxy as DELETE };
