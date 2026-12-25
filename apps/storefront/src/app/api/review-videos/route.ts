import { NextResponse } from "next/server";
import { REVIEW_VIDEO_MAX_BYTES } from "@cartforge/types";
import { forwardVideo } from "./forward";

/** Room for the cover frame and the text fields on top of the video itself. */
const MAX_BODY = REVIEW_VIDEO_MAX_BYTES + 12 * 1024 * 1024;

/**
 * Step 2: registers the video with its cover frame (and, when the API stores the file
 * itself, the video). The body is streamed through, not read into memory.
 */
export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const length = Number(req.headers.get("content-length") ?? "0");
  if (!type.startsWith("multipart/form-data") || !req.body)
    return NextResponse.json({ error: { message: "Send the video as a form." } }, { status: 415 });
  if (length > MAX_BODY)
    return NextResponse.json(
      { error: { message: "Videos can be up to 100 MB." } },
      { status: 413 },
    );
  return forwardVideo("/review-videos", req.body, type, true);
}
