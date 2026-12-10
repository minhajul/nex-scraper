"use client";
import type { UploadResponse } from "@nex/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, fileSize } from "@/lib/client";
import { Alert } from "./feedback";
import { Icon } from "./icon";
import { btn, loader } from "./ui";

/** Matches the API's limits (apps/api/src/uploads/file-types.ts). */
const MAX_FILES = 10;
const MAX_BYTES = 25 * 1024 * 1024;
const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.epub,.txt,.md,.markdown,.csv";

/** Pick or drop up to 10 documents; each becomes its own job, converted to Markdown. */
export function UploadForm() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<UploadResponse | null>(null);

  function add(list: FileList | null) {
    if (!list) return;
    setResult(null);
    setError("");
    setFiles((current) => {
      const names = new Set(current.map((f) => `${f.name}:${f.size}`));
      const next = [...current, ...Array.from(list).filter((f) => !names.has(`${f.name}:${f.size}`))];
      if (next.length > MAX_FILES) setError(`Choose up to ${MAX_FILES} files at a time.`);
      return next.slice(0, MAX_FILES);
    });
  }

  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!files.length || busy) return;
    const tooLarge = files.find((f) => f.size > MAX_BYTES);
    if (tooLarge) {
      setError(`${tooLarge.name} is larger than 25 MB.`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      for (const file of files) form.append("files", file, file.name);
      // Up to 10 files of 25 MB each can take a while to send on a slow connection, so there is no
      // fixed deadline: the proxy's timeout only closes a connection that has gone idle.
      const res = await api<UploadResponse>("uploads", { method: "POST", body: form, timeout: null });
      setFiles([]);
      if (res.accepted.length === 1 && !res.rejected.length) {
        router.push(`/scrapes/${res.accepted[0].id}`);
        return;
      }
      setResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3">
      <label
        htmlFor="upload-files"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          add(event.dataTransfer.files);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed bg-white px-6 py-8 text-center shadow-lifted transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-400 ${
          dragging ? "border-brand-400 bg-brand-50/60" : "border-slate-200 hover:border-brand-300"
        }`}
      >
        <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100">
          <Icon name="upload" size={20} />
        </span>
        <span className="text-[15px] font-medium text-slate-800">Drop files here or click to choose</span>
        <span className="text-[13px] text-slate-500">
          PDF, Word, Excel, PowerPoint, OpenDocument, RTF, EPUB, text, Markdown or CSV · up to {MAX_FILES} files, 25 MB
          each
        </span>
        <input
          ref={input}
          id="upload-files"
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
      </label>

      {files.length > 0 && (
        <div className="mt-3 rounded-2xl bg-white p-2 shadow-soft ring-1 ring-slate-200/80">
          <ul className="flex flex-col">
            {files.map((file, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: the same file can be picked twice; the list is never reordered.
                key={`${file.name}-${index}`}
                className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-slate-50"
              >
                <Icon name="files" size={15} className="shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate text-slate-800">{file.name}</span>
                <span className={`shrink-0 text-xs ${file.size > MAX_BYTES ? "text-red-600" : "text-slate-500"}`}>
                  {fileSize(file.size)}
                </span>
                <button
                  type="button"
                  className="grid size-6 shrink-0 place-items-center rounded-md text-xs text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                  onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                  disabled={busy}
                  aria-label={`Remove ${file.name}`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex justify-end px-1 pb-1">
            <button type="submit" className={btn("primary", "lg")} disabled={busy}>
              {busy ? (
                <>
                  <span className={loader} /> Uploading…
                </>
              ) : (
                <>
                  Upload {files.length} {files.length === 1 ? "file" : "files"} <Icon name="arrow" size={17} />
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="mt-3 flex flex-col gap-2">
          {result.accepted.length > 0 && (
            <Alert variant="info">
              Converting {result.accepted.length} {result.accepted.length === 1 ? "file" : "files"}:{" "}
              {result.accepted.map((file, i) => (
                <span key={file.id}>
                  {i > 0 && ", "}
                  <Link className="font-medium underline" href={`/scrapes/${file.id}`}>
                    {file.fileName}
                  </Link>
                </span>
              ))}
            </Alert>
          )}
          {result.rejected.map((file) => (
            <Alert key={file.fileName} variant="warning">
              <strong>{file.fileName}</strong> was not uploaded: {file.reason}
            </Alert>
          ))}
        </div>
      )}

      {error && <Alert className="mt-3">{error}</Alert>}
    </form>
  );
}
