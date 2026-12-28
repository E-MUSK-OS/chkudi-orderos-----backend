import ffmpegPath from "ffmpeg-static";
import fs from "fs";
import { execFile } from "child_process";

function getFfmpegBinary() {
  const bin = ffmpegPath || "ffmpeg";
  if (ffmpegPath && process.platform !== "win32") {
    try {
      fs.chmodSync(ffmpegPath, 0o755);
    } catch {
      // Best-effort permission ensure on Linux/macOS
    }
  }
  return bin;
}

function runFfmpeg(args) {
  const bin = getFfmpegBinary();
  return new Promise((resolve) => {
    execFile(bin, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ err, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

function parseTimestampToSeconds(hh, mm, ss) {
  const total = Number(hh) * 3600 + Number(mm) * 60 + parseFloat(ss);
  return Number.isFinite(total) ? Math.round(total) : null;
}

export const generateVideoThumbnail = async (videoPath, thumbnailPath) => {
  try {
    // 1. Try 1-second offset first for a representative frame
    await runFfmpeg([
      "-y",
      "-ss",
      "1",
      "-i",
      videoPath,
      "-vframes",
      "1",
      "-vf",
      "scale=320:240:force_original_aspect_ratio=decrease",
      thumbnailPath,
    ]);

    if (fs.existsSync(thumbnailPath) && fs.statSync(thumbnailPath).size > 0) {
      return thumbnailPath;
    }

    // 2. Fallback to first frame (handles < 1s clips or WebM streams without seek cues)
    const fallback = await runFfmpeg([
      "-y",
      "-i",
      videoPath,
      "-vframes",
      "1",
      "-vf",
      "scale=320:240:force_original_aspect_ratio=decrease",
      thumbnailPath,
    ]);

    if (fs.existsSync(thumbnailPath) && fs.statSync(thumbnailPath).size > 0) {
      return thumbnailPath;
    }

    console.warn(
      "Failed to generate thumbnail:",
      fallback.err?.message || "No output frame produced"
    );
    return null;
  } catch (err) {
    console.warn("Failed to generate thumbnail:", err?.message || err);
    return null;
  }
};

export const getVideoDuration = async (videoPath) => {
  if (!ffmpegPath) return null;

  // 1. Fast header check
  const probe = await runFfmpeg(["-i", videoPath]);
  const headerMatch = probe.stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);
  if (headerMatch) {
    return parseTimestampToSeconds(headerMatch[1], headerMatch[2], headerMatch[3]);
  }

  // 2. Fallback for Duration: N/A streams (e.g., MediaRecorder WebM): decode to null muxer and read final time=
  const decode = await runFfmpeg(["-i", videoPath, "-f", "null", "-"]);
  const timeMatches = [...decode.stderr.matchAll(/time=(\d{2}):(\d{2}):(\d{2}\.\d+)/g)];
  if (timeMatches.length > 0) {
    const last = timeMatches[timeMatches.length - 1];
    return parseTimestampToSeconds(last[1], last[2], last[3]);
  }

  return null;
};
