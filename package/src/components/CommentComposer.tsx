"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CommentInputControls } from "../types/comments";
import { placeCommentBox } from "./commentBoxPlacement";

interface Props {
  position: { x: number; y: number };
  /** Short description of what the comment lands on, e.g. "Door" or "drawing". */
  targetLabel: string;
  /** Dot colour for an attached comment. Omitted for a free-form pin. */
  targetColor?: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
  /** The consumer's own input, in place of the plain text box and its buttons. */
  renderInput?: ((controls: CommentInputControls) => React.ReactNode) | undefined;
}

const WIDTH = 244;

/**
 * The in-canvas comment box.
 *
 * Deliberately the whole of the package's comment *content* surface: one text
 * box to start a thread. Reading a thread, replying to it and resolving it are
 * the consumer's — the canvas shows a marker and says which thread it is.
 *
 * With `renderInput` the text box is the consumer's too, and what stays here is
 * the frame: where it sits, what it is a comment on, Escape and clicking away.
 */
export function CommentComposer({ position, targetLabel, targetColor, onSubmit, onCancel, renderInput }: Props) {
  const [text, setText] = useState("");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState({ left: position.x + 12, top: position.y - 12 });

  // Measured, because a consumer's input can grow while it is open (a list of
  // names under an `@`) and must not grow out of the canvas.
  useLayoutEffect(() => {
    const el = wrapperRef.current;
    const area = el?.offsetParent;
    if (!el || !area) return;
    const place = () => {
      const next = placeCommentBox(
        { x: position.x, y: position.y },
        { width: el.offsetWidth, height: el.offsetHeight },
        { width: area.clientWidth, height: area.clientHeight },
      );
      setPlaced((was) => (was.left === next.left && was.top === next.top ? was : next));
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(el);
    watcher.observe(area);
    return () => watcher.disconnect();
  }, [position.x, position.y]);

  useEffect(() => {
    const el = wrapperRef.current?.querySelector<HTMLElement>("textarea, input, [contenteditable='true']");
    if (!el) return;
    el.focus();
    // The click or keystroke that opened this box is still in flight, and the
    // canvas takes focus back when it finishes — so claim it again after.
    const id = window.setTimeout(() => el.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);

  // Clicking away is a cancel, matching the label popover. Armed on the next
  // tick: the mousedown that opened this box is still propagating to document,
  // and would otherwise close it the instant it appeared.
  useEffect(() => {
    let armed = false;
    const arm = window.setTimeout(() => { armed = true; }, 0);
    const onDown = (e: MouseEvent) => {
      if (!armed) return;
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) onCancel();
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      window.clearTimeout(arm);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onCancel]);

  const submit = () => {
    const body = text.trim();
    if (body) onSubmit(body);
  };

  return (
    <div
      ref={wrapperRef}
      style={{
        position: "absolute",
        left: placed.left,
        top: placed.top,
        ...(renderInput ? { minWidth: WIDTH } : { width: WIDTH }),
        background: "var(--ae-bg-surface)",
        border: "1px solid var(--ae-border)",
        borderRadius: 6,
        boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
        zIndex: 200,
        overflow: "hidden",
      }}
      // Keystrokes must not reach the canvas' window-level shortcuts, or
      // typing "b" would switch to the bbox tool mid-sentence.
      onKeyDown={(e) => {
        e.stopPropagation();
        // An input that used Escape itself, to close a list say, has said so.
        if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onCancel(); }
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", borderBottom: "1px solid var(--ae-border-subtle)" }}>
        {targetColor && (
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: targetColor, flexShrink: 0 }} />
        )}
        <span style={{ fontSize: 11, color: "var(--ae-text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Comment on {targetLabel}
        </span>
      </div>

      {renderInput ? renderInput({ submit: onSubmit, cancel: onCancel }) : (
      <div style={{ padding: "8px 10px" }}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
          }}
          placeholder="Write a comment…"
          rows={3}
          style={{
            width: "100%",
            boxSizing: "border-box",
            background: "var(--ae-bg-elevated)",
            border: "1px solid var(--ae-border)",
            borderRadius: 4,
            padding: "6px 8px",
            color: "var(--ae-text-primary)",
            fontSize: 12,
            fontFamily: "inherit",
            lineHeight: 1.45,
            resize: "vertical",
            outline: "none",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8 }}>
          <button
            onClick={submit}
            disabled={!text.trim()}
            style={{
              padding: "4px 10px", borderRadius: 4, fontSize: 12, fontFamily: "inherit",
              border: "1px solid var(--ae-accent)",
              background: text.trim() ? "var(--ae-accent)" : "var(--ae-bg-elevated)",
              color: text.trim() ? "#ffffff" : "var(--ae-text-muted)",
              cursor: text.trim() ? "pointer" : "not-allowed",
            }}
          >
            Comment
          </button>
          <button
            onClick={onCancel}
            style={{
              padding: "4px 10px", borderRadius: 4, fontSize: 12, fontFamily: "inherit",
              border: "1px solid var(--ae-border)", background: "transparent",
              color: "var(--ae-text-secondary)", cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--ae-text-muted)", fontFamily: "monospace" }}>
            ⌘↵
          </span>
        </div>
      </div>
      )}
    </div>
  );
}
