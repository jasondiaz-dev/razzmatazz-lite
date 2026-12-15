#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FFMPEG_BIN_DIR =
  "C:/Users/jason/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.1-full_build/bin";
const FFMPEG = path.join(FFMPEG_BIN_DIR, "ffmpeg.exe");
const FFPROBE = path.join(FFMPEG_BIN_DIR, "ffprobe.exe");
const FONT_FILE = "C:/Windows/Fonts/bahnschrift.ttf";

const VALID_POSITIONS = new Set(["center", "bottom", "bottom-left", "top-left", "lower-third"]);

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function fmtNum(n) {
  return Number(n.toFixed(6)).toString();
}

function escapeFilterPath(filePath) {
  const escaped = filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "'\\\\\\''");
  return `'${escaped}'`;
}

function quoteArg(arg) {
  if (/^[a-zA-Z0-9._/:\\=+-]+$/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

function formatCommand(bin, args) {
  return [bin, ...args].map(quoteArg).join(" ");
}

function runFfmpeg(args) {
  console.log(`\n> ${formatCommand(FFMPEG, args)}`);
  const res = spawnSync(FFMPEG, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.error) {
    fail(`Failed to launch ffmpeg: ${res.error.message}`);
  }
  if (res.status !== 0) {
    if (res.stdout) console.error(res.stdout);
    if (res.stderr) console.error(res.stderr);
    fail(`ffmpeg exited with code ${res.status}`);
  }
  return res;
}

function runFfprobe(args) {
  const res = spawnSync(FFPROBE, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (res.error) {
    fail(`Failed to launch ffprobe: ${res.error.message}`);
  }
  if (res.status !== 0) {
    if (res.stderr) console.error(res.stderr);
    fail(`ffprobe exited with code ${res.status} for: ${formatCommand(FFPROBE, args)}`);
  }
  return res.stdout;
}

function resolveFirstFramePath(patternPath, startNumber) {
  const dir = path.dirname(patternPath);
  const base = path.basename(patternPath);
  const resolvedBase = base.replace(/%0?(\d*)d/, (_, widthStr) => {
    const padWidth = widthStr ? Number.parseInt(widthStr, 10) : 0;
    return String(startNumber).padStart(padWidth, "0");
  });
  return path.join(dir, resolvedBase);
}

function probeVideoDimensions(inputPath) {
  const stdout = runFfprobe([
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "json",
    inputPath,
  ]);
  const parsed = JSON.parse(stdout);
  const stream = parsed.streams?.[0];
  if (!stream || !stream.width || !stream.height) {
    fail(`Could not determine video dimensions for: ${inputPath}`);
  }
  return { width: Number(stream.width), height: Number(stream.height) };
}

function isExactIntegerMultiple(srcW, srcH, dstW, dstH) {
  if (dstW * srcH <= dstH * srcW) {
    return dstW >= srcW && dstW % srcW === 0;
  }
  return dstH >= srcH && dstH % srcH === 0;
}

function buildTextFilter(textSpec, width, height, shotDur, textFilePath) {
  if (!textSpec || typeof textSpec !== "object") {
    fail("shot.text must be an object");
  }
  const lines = Array.isArray(textSpec.lines)
    ? textSpec.lines.map(String)
    : typeof textSpec.lines === "string"
      ? [textSpec.lines]
      : [];
  if (lines.length === 0) {
    fail("shot.text.lines must be a non-empty array of strings");
  }

  const pos = textSpec.pos ?? "bottom-left";
  if (!VALID_POSITIONS.has(pos)) {
    fail(`Invalid shot.text.pos "${pos}". Must be one of: ${[...VALID_POSITIONS].join(", ")}`);
  }

  const size = Number(textSpec.size ?? 64);
  if (!Number.isFinite(size) || size <= 0) {
    fail(`Invalid shot.text.size: ${textSpec.size}`);
  }

  const from = Number(textSpec.from ?? 0);
  const to = Number(textSpec.to ?? shotDur);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    fail(`Invalid shot.text timing: from=${textSpec.from}, to=${textSpec.to}`);
  }

  fs.writeFileSync(textFilePath, lines.join("\n"), "utf8");

  const fade = Math.min(0.15, Math.max(0, (to - from) / 2));
  let alphaExpr = "1";
  if (fade > 0) {
    const t1 = from + fade;
    const t2 = to - fade;
    alphaExpr =
      `if(lt(t,${fmtNum(from)}),0,` +
      `if(lt(t,${fmtNum(t1)}),(t-${fmtNum(from)})/${fmtNum(fade)},` +
      `if(lt(t,${fmtNum(t2)}),1,` +
      `if(lt(t,${fmtNum(to)}),(${fmtNum(to)}-t)/${fmtNum(fade)},0))))`;
  }

  const marginX = Math.round(width * 0.05);
  const marginY = Math.round(height * 0.07);
  const padX = Math.max(12, Math.round(size * 0.35));
  const padY = Math.max(8, Math.round(size * 0.22));
  const lineSpacing = Math.round(size * 0.25);

  let xExpr;
  let yExpr;
  let textAlign;
  switch (pos) {
    case "center":
      xExpr = "(w-text_w)/2";
      yExpr = "(h-text_h)/2";
      textAlign = "C";
      break;
    case "bottom":
      xExpr = "(w-text_w)/2";
      yExpr = `h-text_h-${marginY}`;
      textAlign = "C";
      break;
    case "lower-third":
      xExpr = "(w-text_w)/2";
      yExpr = "h*0.70-text_h/2";
      textAlign = "C";
      break;
    case "bottom-left":
      xExpr = String(marginX);
      yExpr = `h-text_h-${marginY}`;
      textAlign = "L";
      break;
    case "top-left":
      xExpr = String(marginX);
      yExpr = String(marginY);
      textAlign = "L";
      break;
  }

  return [
    `drawtext=fontfile=${escapeFilterPath(FONT_FILE)}`,
    `textfile=${escapeFilterPath(textFilePath)}`,
    "expansion=none",
    `fontsize=${size}`,
    "fontcolor=0xff3ea5",
    "shadowcolor=0x38f4ff",
    "shadowx=4",
    "shadowy=4",
    "box=1",
    "boxcolor=0x000000@0.65",
    `boxborderw=${padY}|${padX}`,
    `line_spacing=${lineSpacing}`,
    `text_align=${textAlign}`,
    `x=${xExpr}`,
    `y=${yExpr}`,
    `alpha='${alphaExpr}'`,
    `enable='between(t,${fmtNum(from)},${fmtNum(to)})'`,
  ].join(":");
}

function parseCliArgs(argv) {
  let sheet = false;
  const positional = [];
  for (const arg of argv) {
    if (arg === "--sheet") {
      sheet = true;
    } else if (arg.startsWith("-")) {
      fail(`Unknown option: ${arg}\nUsage: node tools/trailer/assemble.mjs <timeline.json> <out.mp4> [--sheet]`);
    } else {
      positional.push(arg);
    }
  }
  if (positional.length !== 2) {
    fail("Usage: node tools/trailer/assemble.mjs <timeline.json> <out.mp4> [--sheet]");
  }
  return {
    timelinePath: path.resolve(positional[0]),
    outPath: path.resolve(positional[1]),
    sheet,
  };
}

function validateTimeline(timeline) {
  if (!timeline || typeof timeline !== "object") {
    fail("Timeline JSON must be an object");
  }
  const fps = Number(timeline.fps ?? 30);
  const width = Number(timeline.width ?? 1920);
  const height = Number(timeline.height ?? 1080);

  if (!Number.isFinite(fps) || fps <= 0) fail(`Invalid fps: ${timeline.fps}`);
  if (!Number.isInteger(width) || width <= 0 || width % 2 !== 0) {
    fail(`width must be a positive even integer, got: ${timeline.width}`);
  }
  if (!Number.isInteger(height) || height <= 0 || height % 2 !== 0) {
    fail(`height must be a positive even integer, got: ${timeline.height}`);
  }
  if (!Array.isArray(timeline.shots) || timeline.shots.length === 0) {
    fail("Timeline must contain a non-empty shots array");
  }

  for (let i = 0; i < timeline.shots.length; i++) {
    const shot = timeline.shots[i];
    if (!shot || typeof shot !== "object") fail(`Shot ${i} must be an object`);
    const hasFrames = typeof shot.frames === "string" && shot.frames.length > 0;
    const hasVideo = typeof shot.video === "string" && shot.video.length > 0;
    if (hasFrames === hasVideo) {
      fail(`Shot ${i} must specify exactly one of "frames" or "video"`);
    }
    const dur = Number(shot.dur);
    if (!Number.isFinite(dur) || dur <= 0) {
      fail(`Shot ${i} must have a positive numeric "dur"`);
    }
    if (shot.speed !== undefined) {
      const speed = Number(shot.speed);
      if (!Number.isFinite(speed) || speed <= 0) {
        fail(`Shot ${i} has invalid "speed": ${shot.speed}`);
      }
    }
    if (shot.fadeIn !== undefined && (!Number.isFinite(Number(shot.fadeIn)) || Number(shot.fadeIn) < 0)) {
      fail(`Shot ${i} has invalid "fadeIn": ${shot.fadeIn}`);
    }
    if (shot.fadeOut !== undefined && (!Number.isFinite(Number(shot.fadeOut)) || Number(shot.fadeOut) < 0)) {
      fail(`Shot ${i} has invalid "fadeOut": ${shot.fadeOut}`);
    }
  }

  return { fps, width, height };
}

function main() {
  const { timelinePath, outPath, sheet } = parseCliArgs(process.argv.slice(2));

  if (!fs.existsSync(FFMPEG)) fail(`ffmpeg not found at: ${FFMPEG}`);
  if (!fs.existsSync(FFPROBE)) fail(`ffprobe not found at: ${FFPROBE}`);
  if (!fs.existsSync(FONT_FILE)) fail(`fontfile not found at: ${FONT_FILE}`);
  if (!fs.existsSync(timelinePath)) fail(`Timeline file not found: ${timelinePath}`);

  let timeline;
  try {
    const raw = fs.readFileSync(timelinePath, "utf8").replace(/^\uFEFF/, "");
    timeline = JSON.parse(raw);
  } catch (err) {
    fail(`Failed to parse timeline JSON: ${err.message}`);
  }

  const { fps, width, height } = validateTimeline(timeline);
  const timelineDir = path.dirname(timelinePath);
  const outDir = path.dirname(outPath);
  fs.mkdirSync(outDir, { recursive: true });

  const baseName = path.basename(outPath, path.extname(outPath));
  const tempDir = path.join(outDir, `.assemble-tmp-${baseName}-${process.pid}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    // Allocate frame counts with cumulative rounding so total duration stays within <=0.5 frame of sum(durs)
    let cumDur = 0;
    let prevEndFrame = 0;
    const shotPlans = timeline.shots.map((shot, idx) => {
      cumDur += Number(shot.dur);
      const targetEndFrame = Math.round(cumDur * fps);
      const frameCount = Math.max(1, targetEndFrame - prevEndFrame);
      prevEndFrame += frameCount;
      return {
        index: idx,
        shot,
        frameCount,
        exactDur: frameCount / fps,
      };
    });

    const totalFrames = prevEndFrame;
    const totalDur = totalFrames / fps;
    const timescale = Math.round(fps * 1000);

    console.log(
      `Assembling ${shotPlans.length} shot(s) -> ${totalFrames} frames (${totalDur.toFixed(3)}s @ ${fps} fps, ${width}x${height})`
    );

    const intermediateFiles = [];

    for (const plan of shotPlans) {
      const { index, shot, frameCount, exactDur } = plan;
      const speed = Number(shot.speed ?? 1.0);
      const fadeIn = Number(shot.fadeIn ?? 0);
      const fadeOut = Number(shot.fadeOut ?? 0);
      const flash = Boolean(shot.flash);

      const inputArgs = [];
      const vfParts = [];
      let srcDims;

      if (shot.frames) {
        const framesPattern = path.resolve(timelineDir, shot.frames);
        const startNum = Number(shot.start ?? 0);
        if (!Number.isInteger(startNum) || startNum < 0) {
          fail(`Shot ${index} frames "start" must be a non-negative integer, got: ${shot.start}`);
        }
        const firstFramePath = resolveFirstFramePath(framesPattern, startNum);
        if (!fs.existsSync(firstFramePath)) {
          fail(`Shot ${index} first frame not found: ${firstFramePath}`);
        }
        srcDims = probeVideoDimensions(firstFramePath);

        const inputFramerate = speed === 1.0 ? fps : fps * speed;
        inputArgs.push(
          "-framerate",
          fmtNum(inputFramerate),
          "-start_number",
          String(startNum),
          "-i",
          framesPattern
        );
        if (speed !== 1.0) {
          vfParts.push(`fps=${fmtNum(fps)}`);
        }
        vfParts.push("setpts=PTS-STARTPTS");
      } else {
        const videoPath = path.resolve(timelineDir, shot.video);
        if (!fs.existsSync(videoPath)) {
          fail(`Shot ${index} video not found: ${videoPath}`);
        }
        srcDims = probeVideoDimensions(videoPath);

        const startSec = Number(shot.start ?? 0);
        if (!Number.isFinite(startSec) || startSec < 0) {
          fail(`Shot ${index} video "start" must be a non-negative number, got: ${shot.start}`);
        }
        if (startSec > 0) {
          inputArgs.push("-ss", fmtNum(startSec));
        }
        inputArgs.push("-i", videoPath);

        if (speed !== 1.0) {
          vfParts.push(`setpts=(PTS-STARTPTS)/${fmtNum(speed)}`);
          vfParts.push(`fps=${fmtNum(fps)}`);
        } else {
          vfParts.push(`fps=${fmtNum(fps)}`);
          vfParts.push("setpts=PTS-STARTPTS");
        }
      }

      const exactMultiple = isExactIntegerMultiple(srcDims.width, srcDims.height, width, height);
      const scaleFlags = exactMultiple ? "neighbor" : "lanczos";

      vfParts.push(
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=${scaleFlags}`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`,
        "setsar=1"
      );

      if (shot.text) {
        const textFilePath = path.join(tempDir, `shot-${String(index).padStart(3, "0")}-text.txt`);
        vfParts.push(buildTextFilter(shot.text, width, height, exactDur, textFilePath));
      }

      if (fadeIn > 0) {
        const d = Math.min(fadeIn, exactDur);
        vfParts.push(`fade=t=in:st=0:d=${fmtNum(d)}`);
      }
      if (fadeOut > 0) {
        const d = Math.min(fadeOut, exactDur);
        const st = Math.max(0, exactDur - d);
        vfParts.push(`fade=t=out:st=${fmtNum(st)}:d=${fmtNum(d)}`);
      }
      if (flash) {
        vfParts.push("drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='lt(n,2)'");
      }

      vfParts.push("format=yuv420p");

      const shotFileName = `shot-${String(index).padStart(3, "0")}.mp4`;
      const shotOutPath = path.join(tempDir, shotFileName);
      intermediateFiles.push(shotFileName);

      const shotArgs = [
        "-y",
        ...inputArgs,
        "-vf",
        vfParts.join(","),
        "-an",
        "-frames:v",
        String(frameCount),
        "-r",
        fmtNum(fps),
        "-fps_mode",
        "cfr",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "17",
        "-preset",
        "slow",
        "-video_track_timescale",
        String(timescale),
        shotOutPath,
      ];

      runFfmpeg(shotArgs);

      // Verify exact frame count produced for this shot
      const shotFramesOut = runFfprobe([
        "-v",
        "error",
        "-count_frames",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=nb_read_frames",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        shotOutPath,
      ]).trim();
      const actualFrames = Number.parseInt(shotFramesOut, 10);
      if (actualFrames !== frameCount) {
        fail(
          `Shot ${index} produced ${actualFrames} frames, expected ${frameCount} (source may be too short)`
        );
      }
    }

    // Step 2: Concat intermediates using the concat demuxer
    const concatListPath = path.join(tempDir, "concat.txt");
    const concatListContent = intermediateFiles
      .map((name) => `file '${name.replace(/'/g, "'\\''")}'`)
      .join("\n");
    fs.writeFileSync(concatListPath, `${concatListContent}\n`, "utf8");

    const hasMusic = typeof timeline.music === "string" && timeline.music.length > 0;
    const concatOutPath = hasMusic ? path.join(tempDir, "concat.mp4") : outPath;

    const concatArgs = [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListPath,
      "-c",
      "copy",
    ];
    if (!hasMusic) {
      concatArgs.push("-movflags", "+faststart");
    }
    concatArgs.push(concatOutPath);
    runFfmpeg(concatArgs);

    // Step 3: Mux music if provided
    if (hasMusic) {
      const musicPath = path.resolve(timelineDir, timeline.music);
      if (!fs.existsSync(musicPath)) {
        fail(`Music file not found: ${musicPath}`);
      }
      const musicStart = Number(timeline.musicStart ?? 0);
      if (!Number.isFinite(musicStart) || musicStart < 0) {
        fail(`Invalid musicStart: ${timeline.musicStart}`);
      }

      const fadeInDur = Math.min(0.3, totalDur);
      const fadeOutDur = Math.min(1.0, totalDur);
      const fadeOutStart = Math.max(0, totalDur - fadeOutDur);

      const afParts = [
        "apad",
        `atrim=0:${fmtNum(totalDur)}`,
        "asetpts=PTS-STARTPTS",
        `afade=t=in:st=0:d=${fmtNum(fadeInDur)}`,
        `afade=t=out:st=${fmtNum(fadeOutStart)}:d=${fmtNum(fadeOutDur)}`,
      ];

      const musicInputArgs = [];
      if (musicStart > 0) {
        musicInputArgs.push("-ss", fmtNum(musicStart));
      }
      musicInputArgs.push("-i", musicPath);

      const muxArgs = [
        "-y",
        "-i",
        concatOutPath,
        ...musicInputArgs,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-af",
        afParts.join(","),
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        outPath,
      ];
      runFfmpeg(muxArgs);
    }

    // Step 4: Optional contact sheet
    if (sheet) {
      const sheetOutPath = outPath.replace(/\.mp4$/i, "") === outPath
        ? path.join(outDir, `${baseName}-sheet.png`)
        : `${outPath.replace(/\.mp4$/i, "")}-sheet.png`;

      const cols = 5;
      const thumbCount = Math.max(1, Math.ceil(totalFrames / fps));
      const rows = Math.max(1, Math.ceil(thumbCount / cols));
      const thumbWidth = Math.min(384, width);

      const sheetVf = [
        `select='not(mod(n,${Math.round(fps)}))'`,
        `scale=${thumbWidth}:-2`,
        [
          `drawtext=fontfile=${escapeFilterPath(FONT_FILE)}`,
          "text='%{pts\\:hms}'",
          "x=w-tw-8",
          "y=8",
          "fontsize=20",
          "fontcolor=white",
          "box=1",
          "boxcolor=black@0.7",
          "boxborderw=5",
        ].join(":"),
        `tile=${cols}x${rows}:padding=4:margin=4:color=black`,
      ].join(",");

      const sheetArgs = [
        "-y",
        "-i",
        outPath,
        "-vf",
        sheetVf,
        "-frames:v",
        "1",
        "-fps_mode",
        "vfr",
        sheetOutPath,
      ];
      runFfmpeg(sheetArgs);
      console.log(`Wrote contact sheet: ${sheetOutPath}`);
    }

    console.log(`Done: ${outPath}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
