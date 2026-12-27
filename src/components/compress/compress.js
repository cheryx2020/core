import React, { useState, useRef, useEffect } from 'react';
import styles from './compress.module.scss';
import { DEFAULT_OPTIONS, OUTPUT_FORMATS, isAudioOnlyFormat, isGifFormat } from './ffmpeg-options';
import { formatCommandPreview } from './command-builder';
import { runCompressionJob } from './run-compression-job';
import OptionsPanel from './options-panel';

const TYPES = { COMPRESS: 'compress', GIF: 'gif', CONVERT: 'convert', AUDIO: 'audio', CUSTOM: 'custom' };
const TITLES = { compress: 'Compress Video', gif: 'Convert Video to GIF', convert: 'Convert Video', audio: 'Extract / Convert Audio', custom: 'FFmpeg Custom' };
const DESCRIPTIONS = { compress: 'Reduce the file size while maximizing video quality.', gif: 'Convert your video to GIF format.', convert: 'Convert your video to a different format.', audio: 'Extract or convert the audio track from your video.', custom: 'Full control over FFmpeg options.' };
const defaults = type => {
  if (type === 'gif') return { ...DEFAULT_OPTIONS, outputFormat: 'gif' };
  if (type === 'audio') return { ...DEFAULT_OPTIONS, outputFormat: 'mp3', audioCodec: 'libmp3lame', audioBitrate: '192k' };
  if (type === 'compress') return { ...DEFAULT_OPTIONS, outputFormat: 'mp4', videoCodec: 'libx264', crf: 28, preset: 'fast', audioCodec: 'aac', audioBitrate: '128k' };
  return { ...DEFAULT_OPTIONS };
};
const mb = bytes => (bytes / 1048576).toFixed(2);
const logEvent = (eventAction, event_category, event_label, value) => {
  if (typeof window !== 'undefined' && typeof window.gtag === 'function') window.gtag('event', eventAction, { event_category, event_label, value });
};
const Compress = ({ FFmpeg, fetchFile, coreURL, wasmURL, type = 'compress', defaultOptions = {}, showOptionsPanel = true, onOptionsChange, onCommandPreview, presets = null }) => {
  const [conversionType, setConversionType] = useState(type);
  const [options, setOptions] = useState(() => ({ ...defaults(type), ...defaultOptions }));
  const [panelVisible, setPanelVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [ffmpegLogs, setFfmpegLogs] = useState([]);
  const [outputPreview, setOutputPreview] = useState(null);
  const [outputInfo, setOutputInfo] = useState(null);
  const [inputFileSize, setInputFileSize] = useState(0);
  const [outputFileSize, setOutputFileSize] = useState(0);
  const inputRef = useRef(null);
  const inputFileRef = useRef(null);
  const ffmpegRef = useRef(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const urlRef = useRef(null);
  const outputBlobRef = useRef(null);
  useEffect(() => { if (onOptionsChange) onOptionsChange(options); }, [options, onOptionsChange]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      if (ffmpegRef.current && typeof ffmpegRef.current.terminate === 'function') ffmpegRef.current.terminate();
    };
  }, []);
  useEffect(() => {
    if (!loading) return undefined;
    const id = setInterval(() => setElapsedTime(t => t + 1), 1000);
    return () => clearInterval(id);
  }, [loading]);
  const clearOutput = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    outputBlobRef.current = null;
    setOutputPreview(null);
    setOutputInfo(null);
    setOutputFileSize(0);
  };
  const reset = () => {
    if (busyRef.current) return;
    clearOutput();
    setProgress(0); setElapsedTime(0); setInputFileSize(0);
    setErrorMessage(''); setFfmpegLogs([]);
    inputFileRef.current = null;
    if (inputRef.current) inputRef.current.value = '';
  };
  const processFile = async file => {
    if (!file || busyRef.current) return;
    busyRef.current = true;
    const jobOptions = { ...options };
    setLoading(true); setProgress(0); setElapsedTime(0); setErrorMessage(''); setFfmpegLogs([]);
    clearOutput();
    setInputFileSize(mb(file.size));
    try {
      if (!ffmpegRef.current) {
        const instance = new FFmpeg();
        await instance.load({ coreURL, wasmURL });
        ffmpegRef.current = instance;
      }
      const result = await runCompressionJob({
        ffmpeg: ffmpegRef.current, file, fetchFile, options: jobOptions,
        onProgress: p => { if (mountedRef.current) setProgress(p); },
        onLog: message => { if (mountedRef.current) setFfmpegLogs(lines => [...lines.slice(-499), message]); }
      });
      if (!mountedRef.current) return;
      if (onCommandPreview) {
        const commands = result.commands.map(formatCommandPreview);
        onCommandPreview(commands.length === 2 ? { pass1: commands[0], pass2: commands[1] } : { command: commands[0] });
      }
      const url = URL.createObjectURL(result.blob);
      urlRef.current = url;
      outputBlobRef.current = result.blob;
      setOutputPreview(url);
      setOutputFileSize(mb(result.blob.size));
      setOutputInfo({ name: result.outputName, format: jobOptions.outputFormat, mime: result.blob.type });
      logEvent('compress_success', 'Compress Result', `${conversionType} Success`, `${mb(file.size)} MB`);
    } catch (error) {
      if (mountedRef.current) setErrorMessage(error?.message || 'An unknown error occurred.');
      logEvent('compress_error', 'Compress Result', `${conversionType} Error`, `${mb(file.size)} MB`);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };
  const onFileChange = event => {
    if (busyRef.current) return;
    const file = event.target.files?.[0];
    if (file) { inputFileRef.current = file; logEvent('click', TITLES[conversionType], 'Change File', `${mb(file.size)} MB`); processFile(file); }
  };
  const handleDownload = () => {
    if (!outputPreview || !outputInfo) return;
    logEvent('click', 'Download Result', 'Download Result');
    const anchor = document.createElement('a'); anchor.href = outputPreview; anchor.download = outputInfo.name; anchor.click();
  };
  const handleShare = async () => {
    if (!outputBlobRef.current || !outputInfo || typeof navigator === 'undefined' || !navigator.share) return;
    const file = new File([outputBlobRef.current], outputInfo.name, { type: outputInfo.mime });
    logEvent('click', 'Share Result', 'Share Result');
    try {
      if (navigator.canShare && !navigator.canShare({ files: [file] })) await navigator.share({ title: 'Compressed Video', text: 'Check out this converted file' });
      else await navigator.share({ title: 'Compressed Video', files: [file] });
    } catch (error) { if (error.name !== 'AbortError') console.error('Share failed:', error); }
  };
  const changeType = newType => {
    if (busyRef.current) return;
    clearOutput(); setProgress(0); setElapsedTime(0); setErrorMessage(''); setFfmpegLogs([]);
    setConversionType(newType); setOptions({ ...defaults(newType), ...defaultOptions });
  };
  const pad = n => String(n).padStart(2, '0');
  const duration = n => { const h = Math.floor(n / 3600); return `${h ? `${pad(h)}:` : ''}${pad(Math.floor(n % 3600 / 60))}:${pad(n % 60)}`; };
  const estimate = progress > 0.02 ? duration(Math.max(0, Math.round(elapsedTime / progress - elapsedTime))) : null;
  const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const { wrapper, optionsToggle, errorAlert, logPanel } = styles || {};
  return <div className={`container my-4 ${wrapper || ''}`}>
    <h1 className="text-center">{TITLES[conversionType]}</h1><p className="text-center">{DESCRIPTIONS[conversionType]}</p>
    {type === 'custom' && <div className="d-flex justify-content-center flex-wrap gap-2 mb-3">{Object.values(TYPES).map(t => <button key={t} type="button" disabled={loading} className={`btn btn-sm ${conversionType === t ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => changeType(t)}>{TITLES[t]}</button>)}</div>}
    {showOptionsPanel && <div className="mb-3 text-center"><button type="button" className={`btn btn-sm btn-outline-primary ${optionsToggle || ''}`} disabled={loading} onClick={() => setPanelVisible(v => !v)}>{panelVisible ? 'Hide Settings' : 'Show Settings'}</button></div>}
    {showOptionsPanel && panelVisible && !loading && <OptionsPanel options={options} onChange={setOptions} />}
    <input type="file" ref={inputRef} accept={conversionType === 'audio' ? 'video/*,audio/*' : 'video/*'} disabled={loading} onChange={onFileChange} className="form-control mb-3" />
    {errorMessage && !loading && <div className={`alert alert-danger ${errorAlert || ''}`} role="alert"><strong>Error:</strong><pre>{errorMessage}</pre>{ffmpegLogs.length > 0 && <details><summary>FFmpeg Log</summary><pre>{ffmpegLogs.slice(-30).join('\n')}</pre></details>}</div>}
    {loading && <><div className="progress"><div className="progress-bar" role="progressbar" style={{ width: `${percent}%` }} aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100">{percent}%</div></div><div className="d-flex align-items-center gap-4 mt-2"><h2 className="display-4 fw-bold text-primary mb-0">⏳ {duration(elapsedTime)}</h2>{estimate && <div className="text-muted"><div className="small">Est. remaining</div><div className="fs-5 fw-semibold">{estimate}</div></div>}</div></>}
    {outputPreview && !loading && <div className="mb-3"><div className="d-flex flex-row flex-wrap gap-1"><button type="button" className="btn btn-outline-secondary" data-bs-toggle="collapse" data-bs-target="#compressionDetails" aria-expanded="false" aria-controls="compressionDetails">Show Details</button><button type="button" className="btn btn-success" onClick={handleDownload}>Download {OUTPUT_FORMATS[outputInfo.format]?.label || 'File'}</button>{typeof navigator !== 'undefined' && navigator.share && <button type="button" className="btn btn-primary" onClick={handleShare}>Share</button>}<button type="button" className="btn btn-outline-primary" onClick={() => processFile(inputFileRef.current)}>Re-compress</button><button type="button" className="btn btn-outline-danger" onClick={reset}>Reset</button></div>
    <div className="collapse mt-3" id="compressionDetails"><div className="card card-body text-muted"><div>Input file size: <strong>{inputFileSize} MB</strong></div><div>Output file size: <strong>{outputFileSize} MB</strong></div><div>Compression: <strong>{Number(inputFileSize) > 0 ? `${((1 - Number(outputFileSize) / Number(inputFileSize)) * 100).toFixed(2)}%` : 'N/A'}</strong></div><div>Computation time: <strong>{duration(elapsedTime)}</strong></div>{ffmpegLogs.length > 0 && <details><summary>FFmpeg Log ({ffmpegLogs.length} lines)</summary><div className={logPanel || ''}><pre>{ffmpegLogs.slice(-50).join('\n')}</pre></div></details>}<div className="text-center"><h3>Preview:</h3>{isGifFormat(outputInfo.format) ? <img src={outputPreview} alt="Converted GIF" className="img-fluid mb-3" style={{ maxWidth: '90%' }} /> : isAudioOnlyFormat(outputInfo.format) ? <audio src={outputPreview} controls className="w-100 mb-3" /> : <video src={outputPreview} controls className="img-fluid mb-3" style={{ maxWidth: '90%' }} />}</div></div></div></div>}
  </div>;
};
Compress.CompressType = TYPES;
export default Compress;
