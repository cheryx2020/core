import React, { useState, useRef, useEffect, useCallback } from "react";
import styles from "./compress.module.scss";
import {
  DEFAULT_OPTIONS,
  OUTPUT_FORMATS,
  isAudioOnlyFormat,
  isGifFormat,
} from "./ffmpeg-options";
import { formatCommandPreview } from "./command-builder";
import { runCompressionJob } from "./run-compression-job";
import OptionsPanel from "./options-panel";

// ── Analytics helper ──
const logEvent = (eventData) => {
  if (typeof window !== "undefined" && typeof window.gtag === "function") {
    const { eventAction, event_category, event_label, value } = eventData;
    window.gtag("event", eventAction, { event_category, event_label, value });
  }
};

// ── Constants ──
const COMPRESS_TYPE = {
  COMPRESS: "compress",
  GIF: "gif",
  CONVERT: "convert",
  AUDIO: "audio",
  CUSTOM: "custom",
};
const { COMPRESS, GIF, CONVERT, AUDIO, CUSTOM } = COMPRESS_TYPE;
const TITLE = {
  [COMPRESS]: "Compress Video",
  [GIF]: "Convert Video to GIF",
  [CONVERT]: "Convert Video",
  [AUDIO]: "Extract / Convert Audio",
  [CUSTOM]: "FFmpeg Custom",
};
const DESCRIPTION = {
  [COMPRESS]: "Reduce the file size while maximizing video quality.",
  [GIF]: "Convert your video to GIF format.",
  [CONVERT]: "Convert your video to a different format.",
  [AUDIO]: "Extract or convert the audio track from your video.",
  [CUSTOM]: "Full control over FFmpeg options.",
};

function getDefaultOptionsForType(type) {
  switch (type) {
    case GIF:
      return { ...DEFAULT_OPTIONS, outputFormat: "gif" };
    case AUDIO:
      return {
        ...DEFAULT_OPTIONS,
        outputFormat: "mp3",
        audioCodec: "libmp3lame",
        audioBitrate: "192k",
      };
    case COMPRESS:
      return {
        ...DEFAULT_OPTIONS,
        outputFormat: "mp4",
        videoCodec: "libx264",
        crf: 28,
        preset: "fast",
        audioCodec: "aac",
        audioBitrate: "128k",
      };
    case CONVERT:
    case CUSTOM:
    default:
      return { ...DEFAULT_OPTIONS };
  }
}

function getAcceptAttribute(type) {
  if (type === AUDIO) return "video/*,audio/*";
  return "video/*";
}

const Compress = ({
  FFmpeg,
  fetchFile,
  coreURL,
  wasmURL,
  type = COMPRESS_TYPE.COMPRESS,
  defaultOptions = {},
  showOptionsPanel = true,
  onOptionsChange,
  onCommandPreview,
  presets = null,
}) => {
  const [outputPreview, setOutputPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [conversionType, setConversionType] = useState(type);
  const inputRef = useRef(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [inputFileSize, setInputFileSize] = useState(0);
  const [outputFileSize, setOutputFileSize] = useState(0);
  const ffmpegRef = useRef(null);
  const inputFileRef = useRef(null);
  const [panelVisible, setPanelVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [ffmpegLogs, setFfmpegLogs] = useState([]);
  const outputBlobRef = useRef(null);
  const busyRef = useRef(false);
  const outputURLRef = useRef(null);
  const outputFormatRef = useRef(null);
  const mountedRef = useRef(true);

  const [options, setOptions] = useState(() => ({
    ...getDefaultOptionsForType(type),
    ...defaultOptions,
  }));

  useEffect(() => {
    if (onOptionsChange) onOptionsChange(options);
  }, [options, onOptionsChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (outputURLRef.current) URL.revokeObjectURL(outputURLRef.current);
      if (ffmpegRef.current && typeof ffmpegRef.current.terminate === "function") {
        ffmpegRef.current.terminate();
      }
    };
  }, []);

  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => {
      setElapsedTime((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const startTimer = () => setIsRunning(true);
  const stopTimer = () => setIsRunning(false);

  const loadFFmpeg = async () => {
    const ffmpeg = new FFmpeg();
    await ffmpeg.load({ coreURL, wasmURL });
    ffmpegRef.current = ffmpeg;
  };

  const getFileSize = (data, isGetFromLength) => {
    const size = isGetFromLength ? data.length : data.size;
    return (size / (1024 * 1024)).toFixed(2);
  };

  const clearOutput = () => {
    if (outputURLRef.current) URL.revokeObjectURL(outputURLRef.current);
    outputURLRef.current = null;
    outputFormatRef.current = null;
    outputBlobRef.current = null;
    setOutputPreview(null);
  };

  const processFile = async (file) => {
    if (!file || busyRef.current) return;
    busyRef.current = true;
    const jobOptions = { ...options };
    setLoading(true);
    setProgress(0);
    setElapsedTime(0);
    setErrorMessage("");
    setFfmpegLogs([]);
    clearOutput();
    startTimer();
    setInputFileSize(getFileSize(file));

    try {
      if (!ffmpegRef.current) await loadFFmpeg();
      const { blob, commands } = await runCompressionJob({
        ffmpeg: ffmpegRef.current,
        file,
        fetchFile,
        options: jobOptions,
        onProgress: (p) => { if (mountedRef.current) setProgress(p); },
        onLog: (message) => {
          if (mountedRef.current) setFfmpegLogs((prev) => [...prev.slice(-499), message]);
        },
      });
      if (!mountedRef.current) return;
      if (onCommandPreview) {
        const previews = commands.map(formatCommandPreview);
        onCommandPreview(previews.length === 2
          ? { pass1: previews[0], pass2: previews[1] }
          : { command: previews[0] });
      }
      setOutputFileSize(getFileSize(blob));
      outputBlobRef.current = blob;
      outputFormatRef.current = jobOptions.outputFormat;
      const outputURL = URL.createObjectURL(blob);
      outputURLRef.current = outputURL;
      setOutputPreview(outputURL);
      logEvent({
        eventAction: "compress_success",
        event_category: "Compress Result",
        event_label: `${conversionType} Success`,
        value: getFileSize(file) + " MB",
      });
    } catch (err) {
      if (mountedRef.current) setErrorMessage(err?.message || "An unknown error occurred.");
      logEvent({
        eventAction: "compress_error",
        event_category: "Compress Result",
        event_label: `${conversionType} Error`,
        value: getFileSize(file) + " MB",
      });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        stopTimer();
      }
    }
  };

  const handleFileChange = (e) => {
    if (busyRef.current) return;
    const file = e.target.files?.[0];
    if (file) {
      inputFileRef.current = file;
      logEvent({
        eventAction: "click",
        event_category: TITLE[conversionType] || "Convert",
        event_label: "Change File",
        value: getFileSize(file) + " MB",
      });
      processFile(file);
    }
  };

  const handleRecompress = () => {
    if (inputFileRef.current && !busyRef.current) {
      logEvent({
        eventAction: "click",
        event_category: TITLE[conversionType] || "Convert",
        event_label: "Recompress",
        value: getFileSize(inputFileRef.current) + " MB",
      });
      processFile(inputFileRef.current);
    }
  };

  const handleDownload = () => {
    if (outputPreview) {
      logEvent({
        eventAction: "click",
        event_category: "Download Result",
        event_label: "Download Result",
      });
      const format = OUTPUT_FORMATS[outputFormatRef.current];
      const ext = format ? format.ext : ".mp4";
      const downloadLink = document.createElement("a");
      downloadLink.href = outputPreview;
      downloadLink.download = `output${ext}`;
      downloadLink.click();
    }
  };

  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  const handleShare = async () => {
    if (!outputBlobRef.current) return;
    const format = OUTPUT_FORMATS[outputFormatRef.current];
    const ext = format ? format.ext : ".mp4";
    const mimeType = format ? format.mime : "application/octet-stream";
    const fileName = `output${ext}`;
    const file = new File([outputBlobRef.current], fileName, { type: mimeType });
    logEvent({
      eventAction: "click",
      event_category: "Share Result",
      event_label: "Share Result",
    });
    try {
      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: "Compressed Video",
          text: `Check out this compressed ${format?.label || "video"} file`,
        });
        return;
      }
      await navigator.share({ title: "Compressed Video", files: [file] });
    } catch (err) {
      if (err.name !== "AbortError") console.error("Share failed:", err);
    }
  };

  const reset = () => {
    if (busyRef.current) return;
    clearOutput();
    setProgress(0);
    if (inputRef && inputRef.current) inputRef.current.value = "";
    setElapsedTime(0);
    setInputFileSize(0);
    setOutputFileSize(0);
    setErrorMessage("");
    setFfmpegLogs([]);
    inputFileRef.current = null;
  };

  const handleTypeChange = useCallback(
    (newType) => {
      if (busyRef.current) return;
      setConversionType(newType);
      setOptions({ ...getDefaultOptionsForType(newType), ...defaultOptions });
      reset();
    },
    [defaultOptions]
  );

  const percentageDone = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const hours = Math.floor(elapsedTime / 3600);
  const minutes = Math.floor((elapsedTime % 3600) / 60);
  const seconds = elapsedTime % 60;
  const padTime = (value) => String(value).padStart(2, "0");
  const formattedTime =
    (hours > 0 ? `${padTime(hours)}:` : "") +
    `${padTime(minutes)}:${padTime(seconds)}`;
  const estimatedTimeRemaining =
    progress > 0.02
      ? Math.max(0, Math.round(elapsedTime / progress - elapsedTime))
      : null;
  const formatDuration = (totalSeconds) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return (h > 0 ? `${padTime(h)}:` : "") + `${padTime(m)}:${padTime(s)}`;
  };
  const formattedEstimate =
    estimatedTimeRemaining !== null ? formatDuration(estimatedTimeRemaining) : null;

  const { wrapper, optionsToggle, errorAlert, logPanel } = styles ?? {};
  const audioOnly = isAudioOnlyFormat(outputFormatRef.current || options.outputFormat);
  const gifMode = isGifFormat(outputFormatRef.current || options.outputFormat);

  return (
    <div className={`container my-4 ${wrapper || ""}`}>
      {/* ── Header ── */}
      <h1 className="text-center">{TITLE[conversionType] || TITLE[COMPRESS]}</h1>
      <p className="text-center">
        {DESCRIPTION[conversionType] || DESCRIPTION[COMPRESS]}
      </p>

      {/* ── Type selector (only shown in CUSTOM mode or when multiple types are relevant) ── */}
      {type === CUSTOM && (
        <div className="d-flex justify-content-center flex-wrap gap-2 mb-3">
          {Object.entries(COMPRESS_TYPE).map(([key, value]) => (
            <button
              key={key}
              type="button"
              disabled={loading}
              className={`btn btn-sm ${
                conversionType === value
                  ? "btn-primary"
                  : "btn-outline-secondary"
              }`}
              onClick={() => handleTypeChange(value)}
            >
              {TITLE[value]}
            </button>
          ))}
        </div>
      )}

      {/* ── Options panel toggle ── */}
      {showOptionsPanel && (
        <div className="mb-3 text-center">
          <button
            type="button"
            disabled={loading}
            className={`btn btn-sm btn-outline-primary ${optionsToggle || ""}`}
            onClick={() => setPanelVisible((v) => !v)}
          >
            {panelVisible ? "Hide Settings" : "Show Settings"}
          </button>
        </div>
      )}

      {/* ── Options panel ── */}
      {showOptionsPanel && panelVisible && !loading && (
        <OptionsPanel options={options} onChange={setOptions} />
      )}

      {/* ── File input ── */}
      <input
        type="file"
        ref={inputRef}
        accept={getAcceptAttribute(conversionType)}
        disabled={loading}
        onChange={handleFileChange}
        className="form-control mb-3"
      />

      {/* ── Error display ── */}
      {errorMessage && !loading && (
        <div className={`alert alert-danger ${errorAlert || ""}`} role="alert">
          <strong>Error:</strong>
          <pre>{errorMessage}</pre>
          {ffmpegLogs.length > 0 && (
            <details>
              <summary className="small">FFmpeg Log</summary>
              <pre>{ffmpegLogs.slice(-30).join("\n")}</pre>
            </details>
          )}
        </div>
      )}

      {/* ── Progress ── */}
      {loading && (
        <>
          <div>
            <div className="progress">
              <div
                className="progress-bar"
                role="progressbar"
                style={{ width: `${percentageDone}%` }}
                aria-valuenow={percentageDone}
                aria-valuemin="0"
                aria-valuemax="100"
              >
                {`${percentageDone}%`}
              </div>
            </div>
          </div>
          <div className="d-flex align-items-center gap-4 mt-2">
            <h2 className="display-4 fw-bold text-primary mb-0">
              ⏳ {formattedTime}
            </h2>
            {formattedEstimate !== null && (
              <div className="text-muted">
                <div className="small">Est. remaining</div>
                <div className="fs-5 fw-semibold">{formattedEstimate}</div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Output ── */}
      {outputPreview && !loading && (
        <>
          <div className="mb-3">
            <div className="d-flex flex-row">
              <button
                className="btn btn-outline-secondary"
                type="button"
                data-bs-toggle="collapse"
                data-bs-target="#compressionDetails"
                aria-expanded="false"
                aria-controls="compressionDetails"
                onClick={() => {
                  logEvent({
                    eventAction: "click",
                    event_category: "Behavior",
                    event_label: "Show Details",
                  });
                }}
              >
                Show Details
              </button>
              <button
                onClick={handleDownload}
                className="btn btn-success ms-1"
              >
                Download{" "}
                {OUTPUT_FORMATS[outputFormatRef.current || options.outputFormat]?.label || "File"}
              </button>
              {canShare && (
                <button
                  onClick={handleShare}
                  className="btn btn-primary ms-1"
                >
                  Share
                </button>
              )}
              <button
                onClick={handleRecompress}
                className="btn btn-outline-primary ms-1"
              >
                Re-compress
              </button>
              <button onClick={reset} className="btn btn-outline-danger ms-1">
                Reset
              </button>
            </div>

            <div className="collapse mt-3" id="compressionDetails">
              <div className="card card-body text-muted">
                <div className="mb-2">
                  Input file size:{" "}
                  <span className="fw-bold">{inputFileSize} MB</span>
                </div>
                <div className="mb-2">
                  Output file size:{" "}
                  <span className="fw-bold">{outputFileSize} MB</span>
                </div>
                <div className="mb-2">
                  Compression:{" "}
                  <span className="fw-bold">
                    {inputFileSize && outputFileSize
                      ? `${(
                          (1 - outputFileSize / inputFileSize) *
                          100
                        ).toFixed(2)}%`
                      : "N/A"}
                  </span>
                </div>
                <div className="mb-2">
                  Computation time:{" "}
                  <span className="fw-bold">{formattedTime}</span>
                </div>

                {/* FFmpeg logs */}
                {ffmpegLogs.length > 0 && (
                  <details className="mb-2">
                    <summary className="small text-muted">
                      FFmpeg Log ({ffmpegLogs.length} lines)
                    </summary>
                    <div className={logPanel || ""}>
                      <pre>{ffmpegLogs.slice(-50).join("\n")}</pre>
                    </div>
                  </details>
                )}

                <div className="text-center">
                  <h3>Preview:</h3>
                  {gifMode ? (
                    <img
                      src={outputPreview}
                      alt="Converted GIF"
                      className="img-fluid mb-3"
                      style={{ maxWidth: "90%" }}
                    />
                  ) : audioOnly ? (
                    <audio
                      src={outputPreview}
                      controls
                      className="w-100 mb-3"
                    />
                  ) : (
                    <video
                      src={outputPreview}
                      controls
                      className="img-fluid mb-3"
                      style={{ maxWidth: "90%" }}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

Compress.CompressType = COMPRESS_TYPE;
export default Compress;
