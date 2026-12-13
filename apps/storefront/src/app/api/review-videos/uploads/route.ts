import { NextResponse } from "next/server";
import { forwardVideo } from "../forward";

/** Step 1 of a review video upload: asks the API where the file should go. */
export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 4096)
    return NextResponse.json({ error: { message: "Request too large." } }, { status: 413 });
  return forwardVideo("/review-videos/uploads", text, "application/json");
}
