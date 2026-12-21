import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { URLS } from "@/config/urls";
import { AiOrderResponse } from "@/types/ai.types";
const MAX_DURATION = 60;
const REQUEST_TIMEOUT = 60_000;

const RECORDER_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
];
const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

const getSupportedMimeType = () =>
  typeof MediaRecorder === "undefined"
    ? ""
    : (RECORDER_MIME_TYPES.find((type) =>
        MediaRecorder.isTypeSupported(type),
      ) ?? "");

const getExtension = (mimeType: string) =>
  mimeType.includes("mp4") ? "mp4" : "webm";

interface Props {
  companyId: string;
  branchId: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onOrderGenerated: (response: AiOrderResponse) => void;
}
const VoiceRecorder = ({
  companyId,
  branchId,
  disabled,
  onOrderGenerated,
  onBusyChange,
}: Props) => {
  const [recording, setRecording] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);
  const audioUrlRef = useRef("");
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  useEffect(() => {
    onBusyChange(starting || recording || finalizing || loading || !!audioBlob);
  }, [starting, recording, finalizing, loading, audioBlob, onBusyChange]);
  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseMic = useCallback(() => {
    stopTimer();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, [stopTimer]);

  const clearAudio = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = "";
    }
    setAudioUrl("");
    setAudioBlob(null);
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stopTimer();
    setFinalizing(true);
    setRecording(false);
  }, [stopTimer]);

  const startRecording = async () => {
    if (recording || loading || startingRef.current || disabled) return;
    startingRef.current = true;
    setStarting(true);

    try {
      setError("");
      clearAudio();
      releaseMic();
      setDuration(0);
      chunksRef.current = [];

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Microphone access is not supported. Please use HTTPS and a supported browser.",
        );
      }
      if (typeof MediaRecorder === "undefined") {
        throw new Error("Audio recording is not supported in this browser.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });

      // Permission prompt ke dauran component unmount ho gaya
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        // "audio/webm;codecs=opus" -> "audio/webm" (backend exact MIME match karta hai)
        const type = (recorder.mimeType || mimeType || "audio/webm").split(
          ";",
        )[0];
        const blob = new Blob(chunksRef.current, { type });

        if (blob.size > 0) {
          const objectUrl = URL.createObjectURL(blob);
          audioUrlRef.current = objectUrl;
          setAudioBlob(blob);
          setAudioUrl(objectUrl);
        } else {
          setError("No audio was recorded. Please try again.");
        }
        releaseMic();
        setFinalizing(false);
      };

      recorder.onerror = () => {
        setError("Recording failed. Please try again.");
        releaseMic();
        setRecording(false);
        setFinalizing(false);
      };

      recorder.start(1000);
      startTimeRef.current = Date.now();
      setRecording(true);

      timerRef.current = setInterval(() => {
        const elapsed = Math.min(
          MAX_DURATION,
          Math.floor((Date.now() - startTimeRef.current) / 1000),
        );
        setDuration(elapsed);
        if (elapsed >= MAX_DURATION) stopRecording();
      }, 250);
    } catch (err) {
      releaseMic();
      const e = err as { name?: string; message?: string };

      if (e.name === "NotAllowedError") {
        setError(
          "Microphone permission denied. Please allow microphone access.",
        );
      } else if (e.name === "NotFoundError") {
        setError("No microphone found on your device.");
      } else {
        setError(e.message || "Unable to start recording.");
      }
    } finally {
      startingRef.current = false;
      if (mountedRef.current) setStarting(false);
    }
  };

  const deleteRecording = () => {
    clearAudio();
    setDuration(0);
    setError("");
  };

  const submitVoice = async () => {
    if (!audioBlob || loading || disabled || abortRef.current) return;

    if (!companyId || !branchId) {
      setError("Restaurant details are missing.");
      return;
    }

    if (!audioBlob.size) {
      setError("Recording is empty. Please record again.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");

    try {
      const form = new FormData();

      form.append("companyId", companyId);
      form.append("branchId", branchId);

      form.append(
        "audio",
        audioBlob,
        `voice-order.${getExtension(audioBlob.type)}`,
      );

      const { data } = await axios.post<AiOrderResponse>(
        URLS.api.orderByVoice,
        form,
        {
          signal: controller.signal,
          timeout: REQUEST_TIMEOUT,
        },
      );

      if (!data.success && data.status !== "clarification_required") {
        throw new Error(data.message || "Could not process your voice order.");
      }

      if (!mountedRef.current || controller.signal.aborted) return;

      // Pass complete API response to parent
      onOrderGenerated(data);

      // Clear recording after successful processing
      clearAudio();
      setDuration(0);
    } catch (err: unknown) {
      if (!axios.isCancel(err) && mountedRef.current) {
        console.error("Voice order failed:", err);

        setError(
          axios.isAxiosError(err)
            ? err.response?.data?.message ||
                "Could not process voice order. Please retry."
            : err instanceof Error
              ? err.message
              : "Please retry.",
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;

        if (mountedRef.current) {
          setLoading(false);
        }
      }
    }
  };
  // Unmount cleanup
  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();

      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      releaseMic();

      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, [releaseMic]);

  return (
    <div className="combined-voice">
      <div className="combined-voice__bar">
        <span role="status">
          {starting
            ? "Allow microphone access…"
            : recording
              ? `Listening… ${formatTime(duration)} / 01:00`
              : finalizing
                ? "Saving recording…"
                : loading
                  ? "Finding your menu items…"
                  : audioBlob
                    ? "Recording ready"
                    : "Prefer speaking?"}
        </span>
        <button
          type="button"
          className={`voice-mic combined-mic${recording ? " is-recording" : ""}`}
          disabled={disabled || starting || finalizing || loading}
          onClick={recording ? stopRecording : startRecording}
          aria-label={recording ? "Stop recording" : "Record voice"}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            {recording ? (
              <rect
                x="6"
                y="6"
                width="12"
                height="12"
                rx="2"
                fill="currentColor"
              />
            ) : (
              <>
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </>
            )}
          </svg>
        </button>
      </div>
      {recording && (
        <div className="combined-progress" aria-hidden="true">
          <span style={{ width: `${(duration / MAX_DURATION) * 100}%` }} />
        </div>
      )}
      {audioUrl && (
        <div className="combined-playback">
          <audio controls src={audioUrl} className="voice-order__audio" />
          <div className="combined-actions">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || disabled}
              onClick={deleteRecording}
            >
              Discard
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loading || disabled}
              onClick={submitVoice}
            >
              {loading ? "Processing order…" : "Generate voice order"}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="ai-message ai-message--error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
export default VoiceRecorder;
