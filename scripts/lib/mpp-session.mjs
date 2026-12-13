// ABOUTME: Signs in to MPP for the Node scripts and returns the session cookie header.
// ABOUTME: Errors name the HTTP status or MPP's answer, never the user name or password.

export async function signIn({ base, user, pass, fetchImpl = fetch }) {
  const res = await fetchImpl(`${base}/api/login/check_login`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-requested-with": "XMLHttpRequest",
    },
    body: new URLSearchParams({ user, pass }),
  });
  const text = await res.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`sign-in returned non-JSON (HTTP ${res.status})`);
  }
  if (payload.status !== "success") throw new Error(`sign-in refused: ${payload.status ?? "unknown status"}`);
  const cookies = res.headers.getSetCookie?.() ?? [];
  const session = cookies.map((cookie) => cookie.split(";")[0]).filter((cookie) => cookie.includes("="));
  if (session.length === 0) throw new Error("sign-in succeeded but set no session cookie");
  return session.join("; ");
}
