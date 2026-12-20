"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Send,
} from "lucide-react";
import { extractApiError, formatDateTime } from "./format";
import { NoticeItem } from "./types";

interface NoticesTabProps {
  onNotify: (type: "success" | "error", message: string) => void;
}

export default function NoticesTab({ onNotify }: NoticesTabProps) {
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [audience, setAudience] = useState<"ALL" | "TEACHERS" | "PARENTS">(
    "ALL"
  );
  const [priority, setPriority] = useState<"NORMAL" | "HIGH">("NORMAL");
  const [whatsappBroadcast, setWhatsappBroadcast] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const fetchNotices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/notices", { cache: "no-store" });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as { notices: NoticeItem[] };
      setNotices(json.notices ?? []);
    } catch {
      onNotify("error", "Failed to load notices");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void fetchNotices();
  }, [fetchNotices]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishing(true);
    try {
      const res = await fetch("/api/admin/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          audience,
          priority,
          whatsappBroadcast,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as {
        notice: NoticeItem;
        broadcastCount: number;
      };
      setTitle("");
      setContent("");
      setWhatsappBroadcast(false);
      onNotify(
        "success",
        whatsappBroadcast
          ? `Notice published & broadcast to ${json.broadcastCount} WhatsApp recipients`
          : "Notice published to selected dashboards"
      );
      await fetchNotices();
    } catch {
      onNotify("error", "Failed to publish notice");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
      {/* Publish Notice Form */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
        <div className="mb-4 flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Publish Notice &amp; Broadcast
            </h2>
            <p className="text-xs text-slate-500">
              Announcements appear across targeted dashboards immediately.
            </p>
          </div>
        </div>

        <form onSubmit={handlePublish} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Notice Title
            </label>
            <input
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Parent-Teacher Meeting Schedule"
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Target Audience
              </label>
              <select
                value={audience}
                onChange={(e) =>
                  setAudience(
                    e.target.value as "ALL" | "TEACHERS" | "PARENTS"
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="ALL">All (Parents &amp; Teachers)</option>
                <option value="PARENTS">Parents / Students Only</option>
                <option value="TEACHERS">Teachers Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as "NORMAL" | "HIGH")
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High Priority</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Announcement Message
            </label>
            <textarea
              required
              rows={5}
              maxLength={4000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write clear instructions, dates, or campus updates..."
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
            <input
              type="checkbox"
              checked={whatsappBroadcast}
              onChange={(e) => setWhatsappBroadcast(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600"
            />
            <span>
              <strong className="block font-semibold">
                Broadcast via WhatsApp
              </strong>
              Dispatches <code>school_announcement</code> WhatsApp message to
              all active recipients in the selected audience.
            </span>
          </label>

          <button
            type="submit"
            disabled={publishing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {publishing ? "Publishing..." : "Publish Announcement"}
          </button>
        </form>
      </section>

      {/* Notice Board History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-indigo-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                School Notice Board
              </h3>
              <p className="text-xs text-slate-500">
                Published circulars and WhatsApp broadcast status
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchNotices()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>

        {loading && notices.length === 0 ? (
          <div className="h-44 animate-pulse rounded-xl bg-slate-100" />
        ) : notices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            No notices published yet.
          </div>
        ) : (
          <div className="space-y-3">
            {notices.map((notice) => (
              <article
                key={notice.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h4 className="font-semibold text-slate-900">
                    {notice.title}
                  </h4>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {notice.priority === "HIGH" && (
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
                        HIGH PRIORITY
                      </span>
                    )}
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                      {notice.audience}
                    </span>
                    {notice.whatsappBroadcast && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                        <MessageSquare className="h-3 w-3" />
                        WhatsApp Sent
                      </span>
                    )}
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                  {notice.content}
                </p>
                <p className="mt-3 text-[11px] text-slate-400">
                  Published by {notice.publishedBy.name} &middot;{" "}
                  {formatDateTime(notice.createdAt)}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
