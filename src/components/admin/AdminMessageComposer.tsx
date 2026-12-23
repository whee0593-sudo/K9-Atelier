"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CallCustomerButton } from "@/components/admin/CallCustomerButton";
import { SmsInboxCalendar } from "@/components/admin/SmsInboxCalendar";
import { matchesInboxSearch, smsDay, SMS_TIME_ZONE } from "@/lib/sms/inbox-calendar";
import {
  STAFF_SMS_MAX_CHARS,
  buildStaffCustomerSms,
  formatStaffRecipientLabel,
  hasStaffSmsRecipientIdentity,
  matchesStaffRecipientSearch,
  type StaffSmsRecipient,
  type StudioUnknownCaller,
} from "@/lib/sms/staff-compose-copy";
import { isValidSmsPhone, normalizePhoneToE164 } from "@/lib/sms/phone";
import {
  staffSmsMediaProxyPath,
  type StaffSmsInboxItem,
} from "@/lib/sms/inbox-copy";
import { buildPreviewStaffMessages } from "@/lib/sms/staff-compose-preview";

function inboxMediaSrc(url: string, preview: boolean) {
  if (preview || url.startsWith("/")) return url;
  return staffSmsMediaProxyPath(url);
}

export const INITIAL_VISIBLE_RECENT_CALLERS = 2;
export const RECENT_CALLERS_PAGE_SIZE = 5;

export function nextVisibleRecentCallerCount(current: number, total: number) {
  return Math.min(total, current + RECENT_CALLERS_PAGE_SIZE);
}

export function CallerTextDialog({
  open,
  phone,
  label,
  message,
  sending = false,
  error = null,
  onMessageChange,
  onClose,
  onSend,
}: {
  open: boolean;
  phone: string;
  label?: string;
  message: string;
  sending?: boolean;
  error?: string | null;
  onMessageChange: (message: string) => void;
  onClose: () => void;
  onSend: () => void;
}) {
  const titleId = useId();
  const fieldId = useId();
  const trimmed = message.trim();
  const canSend =
    trimmed.length > 0 && trimmed.length <= STAFF_SMS_MAX_CHARS && !sending;

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !sending) onClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sending, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="presentation"
      onClick={() => {
        if (!sending) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md rounded-2xl border border-lavender/30 bg-cream p-6 pt-12 shadow-sm"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id={titleId} className="pr-10 text-sm font-medium text-text">
          {label || phone}
        </h3>
        {label ? <p className="mt-1 text-xs text-text-muted">{phone}</p> : null}
        <button
          type="button"
          disabled={sending}
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full text-2xl font-light leading-none text-text-muted transition hover:bg-lavender-light hover:text-text disabled:opacity-50"
        >
          ×
        </button>
        <label htmlFor={fieldId} className="sr-only">
          Message
        </label>
        <textarea
          id={fieldId}
          value={message}
          onChange={(event) => onMessageChange(event.target.value)}
          rows={5}
          maxLength={STAFF_SMS_MAX_CHARS}
          autoFocus
          disabled={sending}
          placeholder="Write a message…"
          className="mt-4 w-full resize-none rounded-xl border border-lavender/40 bg-cream px-4 py-3 text-sm text-text disabled:opacity-60"
        />
        <p className="mt-1 text-xs text-text-muted">
          {trimmed.length}/{STAFF_SMS_MAX_CHARS} · Sent as “K9 ATELIER: …”
        </p>
        {error ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          disabled={!canSend}
          onClick={onSend}
          className="mt-4 rounded-xl bg-gold px-6 py-2.5 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-50"
        >
          {sending ? "Sending…" : "Send text"}
        </button>
      </div>
    </div>
  );
}

export function RecentCallersList({
  callers,
  sending = false,
  sendError = null,
  preview = false,
  onSendMessage,
}: {
  callers: StudioUnknownCaller[];
  sending?: boolean;
  sendError?: string | null;
  preview?: boolean;
  onSendMessage: (phone: string, message: string) => Promise<boolean> | boolean;
}) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_RECENT_CALLERS);
  const [target, setTarget] = useState<StudioUnknownCaller | null>(null);
  const [draft, setDraft] = useState("");

  function closeComposer() {
    if (sending) return;
    setTarget(null);
    setDraft("");
  }

  async function sendDraft() {
    if (!target) return;
    const sent = await onSendMessage(target.phone, draft);
    if (sent) {
      setTarget(null);
      setDraft("");
    }
  }

  return (
    <>
      {callers.length === 0 ? (
        <p className="mt-4 text-sm text-text-muted">
          Numbers that call the studio will appear here.
        </p>
      ) : (
        <>
          <ul className="mt-5 space-y-3">
            {callers.slice(0, visibleCount).map((caller) => (
              <li
                key={`${caller.phone}-${caller.calledAt}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lavender/30 px-4 py-3 text-sm"
              >
                <div>
                  <a
                    href={`tel:${caller.phone}`}
                    className="font-medium text-text underline-offset-2 hover:underline"
                  >
                    {caller.label || caller.phone}
                  </a>
                  {caller.label ? (
                    <p className="mt-1 text-xs text-text-muted">{caller.phone}</p>
                  ) : null}
                  <p className="mt-1 text-xs text-text-muted">
                    Called {new Date(caller.calledAt).toLocaleString()}
                    {caller.introSentAt ? " · text sent" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <CallCustomerButton
                    phone={caller.phone}
                    label="Call back"
                    preview={preview}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setTarget(caller);
                      setDraft("");
                    }}
                    className="rounded-xl border border-lavender/40 px-4 py-2 text-sm font-medium text-text hover:border-gold/40"
                  >
                    Send text
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {visibleCount < callers.length ? (
            <div className="mt-3 flex justify-center">
              <button
                type="button"
                onClick={() =>
                  setVisibleCount((current) =>
                    nextVisibleRecentCallerCount(current, callers.length),
                  )
                }
                className="rounded-xl border border-lavender/40 px-6 py-2 text-sm font-medium text-text hover:border-gold/40"
              >
                More
              </button>
            </div>
          ) : null}
        </>
      )}
      <CallerTextDialog
        open={target != null}
        phone={target?.phone ?? ""}
        label={target?.label}
        message={draft}
        sending={sending}
        error={sendError}
        onMessageChange={setDraft}
        onClose={closeComposer}
        onSend={() => void sendDraft()}
      />
    </>
  );
}

export function AdminMessageComposer({
  preview = false,
  initialCustomerId = "",
  initialPhone = "",
}: {
  preview?: boolean;
  initialCustomerId?: string;
  initialPhone?: string;
}) {
  const [recipients, setRecipients] = useState<StaffSmsRecipient[]>([]);
  const [inbox, setInbox] = useState<StaffSmsInboxItem[]>([]);
  const today = smsDay(new Date());
  const [inboxDate, setInboxDate] = useState(today);
  const [inboxSearch, setInboxSearch] = useState("");
  const searchingInbox = Boolean(inboxSearch.trim());
  const { recipientsById, recipientsByPhone } = useMemo(() => {
    const byPhone = new Map<string, StaffSmsRecipient | null>();
    for (const recipient of recipients) {
      const phone = normalizePhoneToE164(recipient.phone);
      if (phone) byPhone.set(phone, byPhone.has(phone) ? null : recipient);
    }
    return {
      recipientsById: new Map(recipients.map((item) => [item.id, item])),
      recipientsByPhone: byPhone,
    };
  }, [recipients]);
  const inboxDays = useMemo(() => inbox.map((item) => smsDay(item.createdAt)), [inbox]);
  const visibleInbox = inbox.flatMap((item, index) => {
    if (!searchingInbox && inboxDays[index] !== inboxDate) return [];
    const recipient = item.customerId
      ? recipientsById.get(item.customerId)
      : recipientsByPhone.get(normalizePhoneToE164(item.phone) ?? "");
    if (searchingInbox && !matchesInboxSearch(item, recipient ?? undefined, inboxSearch)) return [];
    if (!recipient || item.customerName !== "Unknown") return [item];
    return [{ ...item, customerName: recipient.name, petNames: item.petNames || recipient.petNames.join(", ") }];
  });
  const [unknownCallers, setUnknownCallers] = useState<StudioUnknownCaller[]>([]);
  const [introPreview, setIntroPreview] = useState("");
  const [knownCallerPreview, setKnownCallerPreview] = useState("");
  const [introPhone, setIntroPhone] = useState("");
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [phone, setPhone] = useState(initialPhone);
  const appliedContact = useRef(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendingIntro, setSendingIntro] = useState<string | null>(null);
  const [callerTextSending, setCallerTextSending] = useState(false);
  const [callerTextError, setCallerTextError] = useState<string | null>(null);
  const [importingPhotos, setImportingPhotos] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photoDialog = useRef<HTMLDialogElement>(null);
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const replyDialog = useRef<HTMLDialogElement>(null);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const [replyTarget, setReplyTarget] = useState<StaffSmsInboxItem | null>(null);
  const [reply, setReply] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyStatus, setReplyStatus] = useState("");

  const load = useCallback(async () => {
    if (preview) {
      const sample = buildPreviewStaffMessages();
      const visible = sample.recipients.filter(hasStaffSmsRecipientIdentity);
      setRecipients(visible);
      setInbox(sample.inbox);
      setUnknownCallers(sample.unknownCallers);
      setIntroPreview(sample.introPreview);
      setKnownCallerPreview(sample.knownCallerPreview);
      setCustomerId((current) =>
        visible.some((item) => item.id === current) ? current : "",
      );
      return;
    }
    const response = await fetch("/api/admin/messages", {
      credentials: "include",
    });
    const body = (await response.json()) as {
      recipients?: StaffSmsRecipient[];
      inbox?: StaffSmsInboxItem[];
      unknownCallers?: StudioUnknownCaller[];
      introPreview?: string;
      knownCallerPreview?: string;
      error?: string;
    };
    if (!response.ok) {
      throw new Error(body.error ?? "Could not load customers.");
    }
    const list = (body.recipients ?? []).filter(hasStaffSmsRecipientIdentity);
    setRecipients(list);
    setInbox(body.inbox ?? []);
    setUnknownCallers(body.unknownCallers ?? []);
    if (body.introPreview) setIntroPreview(body.introPreview);
    if (body.knownCallerPreview) setKnownCallerPreview(body.knownCallerPreview);
    setCustomerId((current) =>
      list.some((item) => item.id === current) ? current : "",
    );
  }, [preview]);

  useEffect(() => {
    let cancelled = false;
    void load()
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load customers.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  useEffect(() => {
    if (appliedContact.current || recipients.length === 0) return;
    if (!initialCustomerId && !initialPhone) {
      appliedContact.current = true;
      return;
    }
    const match = initialCustomerId
      ? recipients.find((item) => item.id === initialCustomerId)
      : undefined;
    if (match) {
      setCustomerId(match.id);
      setPhone((current) => current || match.phone || initialPhone);
    } else if (initialPhone) {
      setPhone((current) => current || initialPhone);
    }
    appliedContact.current = true;
  }, [initialCustomerId, initialPhone, recipients]);

  const selected = recipients.find((item) => item.id === customerId);
  const replyRecipient = replyTarget?.customerId
    ? recipientsById.get(replyTarget.customerId)
    : recipientsByPhone.get(normalizePhoneToE164(replyTarget?.phone ?? "") ?? "");
  const savedReplyName = replyTarget?.customerName.trim() ?? "";
  const hasSavedReplyName =
    !/^(?:unknown(?: customer)?|[^\s@]+@[^\s@]+)$/i.test(savedReplyName) &&
    !isValidSmsPhone(savedReplyName);
  const firstName = replyRecipient?.firstName.trim() ?? "";
  const lastName = replyRecipient?.lastName.trim() ?? "";
  const petNames = replyRecipient?.petNames.join(", ") || replyTarget?.petNames.trim();
  const ownerName = [firstName, lastName].filter(Boolean).join(" ") ||
    (hasSavedReplyName ? savedReplyName : "");
  const replyLabel = [
    petNames,
    ownerName,
    petNames && firstName && lastName ? undefined : replyTarget?.phone,
  ].filter(Boolean).join(" · ");
  const filteredRecipients = recipients.filter((item) =>
    matchesStaffRecipientSearch(item, submittedSearch),
  );
  const customerSelectValue = selected?.id ?? "";
  const canSendToNumber = isValidSmsPhone(phone) || Boolean(selected?.canText);
  const canSend =
    canSendToNumber &&
    message.trim().length > 0 &&
    message.trim().length <= STAFF_SMS_MAX_CHARS &&
    !sending;

  function handleSearch() {
    const query = search.trim();
    setSubmittedSearch(query);
    if (!query) return;

    const firstMatch = recipients.find((item) =>
      matchesStaffRecipientSearch(item, query),
    );
    setCustomerId(firstMatch?.id ?? "");
    setPhone(firstMatch?.phone ?? "");
  }

  async function handleSend(event: React.FormEvent) {
    event.preventDefault();
    if (!canSend) return;

    setSending(true);
    setError(null);
    if (preview) {
      const to = phone.trim() || selected?.phone || "";
      setInbox((current) => [
        {
          id: `preview-out-${Date.now()}`,
          direction: "outbound",
          customerName: selected?.name || to,
          petNames: selected?.petNames.join(", ") ?? "",
          phone: to,
          body: buildStaffCustomerSms(message.trim()),
          mediaUrls: [],
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
      setMessage("");
      setSending(false);
      return;
    }
    try {
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selected?.id,
          phone: phone.trim() || selected?.phone,
          message: message.trim(),
        }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not send the text.");
        return;
      }

      setMessage("");
      await load();
    } catch {
      setError("Could not send the text.");
    } finally {
      setSending(false);
    }
  }

  async function sendCallerText(phone: string, message: string) {
    const trimmedPhone = phone.trim();
    const trimmedMessage = message.trim();
    if (
      !trimmedPhone ||
      !trimmedMessage ||
      trimmedMessage.length > STAFF_SMS_MAX_CHARS ||
      callerTextSending
    ) {
      return false;
    }

    setCallerTextSending(true);
    setCallerTextError(null);
    if (preview) {
      const caller = unknownCallers.find((item) => item.phone === trimmedPhone);
      setInbox((current) => [
        {
          id: `preview-out-${Date.now()}`,
          direction: "outbound",
          customerName: caller?.label || trimmedPhone,
          petNames: "",
          phone: trimmedPhone,
          body: buildStaffCustomerSms(trimmedMessage),
          mediaUrls: [],
          createdAt: new Date().toISOString(),
        },
        ...current,
      ]);
      setCallerTextSending(false);
      return true;
    }

    try {
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: trimmedPhone,
          message: trimmedMessage,
        }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setCallerTextError(body.error ?? "Could not send the text.");
        return false;
      }
      await load();
      return true;
    } catch {
      setCallerTextError("Could not send the text.");
      return false;
    } finally {
      setCallerTextSending(false);
    }
  }

  function openReply(item: StaffSmsInboxItem) {
    setReplyTarget(item);
    setReply("");
    setReplyError(null);
    setReplyStatus("");
    replyDialog.current?.showModal();
    replyInput.current?.focus();
  }

  async function sendReply(event: React.FormEvent) {
    event.preventDefault();
    const message = reply.trim();
    if (
      sendingReply ||
      !replyTarget ||
      !isValidSmsPhone(replyTarget.phone) ||
      !message ||
      message.length > STAFF_SMS_MAX_CHARS
    ) return;

    setSendingReply(true);
    setReplyError(null);
    try {
      if (preview) {
        const sent: StaffSmsInboxItem = {
          customerName: replyTarget.customerName,
          petNames: replyTarget.petNames,
          phone: replyTarget.phone,
          mediaUrls: [],
          id: `preview-reply-${Date.now()}`,
          direction: "outbound",
          body: buildStaffCustomerSms(message),
          createdAt: new Date().toISOString(),
        };
        setInbox((current) => [sent, ...current]);
      } else {
        const response = await fetch("/api/admin/messages", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: replyTarget.phone, message }),
        });
        if (!response.ok) {
          const body = (await response.json()) as { error?: string };
          setReplyError(body.error ?? "Could not send the reply.");
          return;
        }
      }
      replyDialog.current?.close();
      setReplyStatus(preview ? "Preview reply added." : "Reply sent.");
    } catch {
      setReplyError("Could not send the reply.");
      return;
    } finally {
      setSendingReply(false);
    }

    if (!preview) {
      try {
        await load();
      } catch {
        setReplyStatus("Reply sent. Could not refresh texts.");
      }
    }
  }

  async function sendIntro(phone: string) {
    const trimmed = phone.trim();
    if (!trimmed || sendingIntro) return;
    setSendingIntro(trimmed);
    setError(null);
    if (preview) {
      setUnknownCallers((current) => {
        const stamp = new Date().toISOString();
        const exists = current.some((caller) => caller.phone === trimmed);
        if (exists) {
          return current.map((caller) =>
            caller.phone === trimmed
              ? { ...caller, introSentAt: stamp }
              : caller,
          );
        }
        return [
          { phone: trimmed, calledAt: stamp, introSentAt: stamp },
          ...current,
        ];
      });
      setIntroPhone("");
      setSendingIntro(null);
      return;
    }
    try {
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ introPhone: trimmed }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "Could not send the missed-call text.");
        return;
      }
      setIntroPhone("");
      await load();
    } catch {
      setError("Could not send the missed-call text.");
    } finally {
      setSendingIntro(null);
    }
  }

  return (
    <div className="space-y-8">
      <dialog
        ref={photoDialog}
        aria-label="Customer photo"
        onClose={() => setPhotoSrc(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="fixed inset-0 m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-black/90 open:flex open:flex-col open:items-end"
      >
        <button
          type="button"
          onClick={() => photoDialog.current?.close()}
          className="mb-2 flex h-12 items-center gap-2 rounded-full bg-white px-5 font-semibold text-black"
        >
          <span aria-hidden="true" className="text-2xl">×</span>
          Close
        </button>
        {photoSrc && (
          <img
            src={photoSrc}
            alt="Customer photo"
            className="max-h-[calc(100dvh-8rem)] max-w-[94vw] object-contain"
          />
        )}
      </dialog>
      <dialog
        ref={replyDialog}
        aria-labelledby="sms-reply-title"
        onCancel={(event) => {
          if (sendingReply) event.preventDefault();
        }}
        className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-lavender/40 bg-cream p-6 text-text backdrop:bg-black/40"
      >
        <form onSubmit={sendReply} className="space-y-4">
          <h3 id="sms-reply-title" className="font-medium text-gold-dark">
            Reply to {replyLabel}
          </h3>
          <textarea
            ref={replyInput}
            aria-label="Reply message"
            rows={4}
            maxLength={STAFF_SMS_MAX_CHARS}
            value={reply}
            disabled={sendingReply}
            onChange={(event) => setReply(event.target.value)}
            className="w-full rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
          />
          {replyError ? (
            <p role="alert" className="text-sm text-red-700">{replyError}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={sendingReply}
              onClick={() => replyDialog.current?.close()}
              className="rounded-xl border border-lavender/40 px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sendingReply || !reply.trim()}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-50"
            >
              {sendingReply ? "Sending…" : "Send"}
            </button>
          </div>
        </form>
      </dialog>
      <section className="rounded-2xl border border-lavender/30 bg-cream p-6">
        <h3 className="font-medium text-gold-dark">Recent callers</h3>
        <form
          className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void sendIntro(introPhone);
          }}
        >
          <div className="flex-1">
            <label htmlFor="intro-phone" className="block text-sm font-medium text-text">
              Mobile number
            </label>
            <input
              id="intro-phone"
              type="tel"
              value={introPhone}
              onChange={(event) => setIntroPhone(event.target.value)}
              placeholder="(561) 555-0123"
              className="mt-1.5 w-full rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={!introPhone.trim() || Boolean(sendingIntro)}
            className="rounded-xl bg-gold px-6 py-2.5 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-50"
          >
            {sendingIntro === introPhone.trim()
              ? "Sending…"
              : "Send missed-call text"}
          </button>
        </form>
        {introPreview || knownCallerPreview ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {introPreview ? (
              <details>
                <summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-text-muted">
                  Unknown caller
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-xs text-text-muted">
                  {introPreview}
                </p>
              </details>
            ) : null}
            {knownCallerPreview ? (
              <details>
                <summary className="cursor-pointer text-xs font-medium uppercase tracking-[0.12em] text-text-muted">
                  Known guest
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-xs text-text-muted">
                  {knownCallerPreview}
                </p>
              </details>
            ) : null}
          </div>
        ) : null}
        {error ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        <RecentCallersList
          callers={unknownCallers}
          sending={callerTextSending}
          sendError={callerTextError}
          preview={preview}
          onSendMessage={sendCallerText}
        />
      </section>

      <form
        onSubmit={handleSend}
        className="rounded-2xl border border-lavender/30 bg-cream p-6"
      >
        <h3 className="font-medium text-gold-dark">Text a customer</h3>

        <div className="mt-6 space-y-4">
          <div>
            <label htmlFor="sms-search" className="block text-sm font-medium text-text">
              Search
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="sms-search"
                type="search"
                value={search}
                onChange={(event) => {
                  const value = event.target.value;
                  setSearch(value);
                  if (!value.trim()) setSubmittedSearch("");
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  handleSearch();
                }}
                placeholder="Pet name, first name, last name, or phone"
                disabled={loading || recipients.length === 0}
                className="min-w-0 flex-1 rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={handleSearch}
                disabled={loading || recipients.length === 0}
                className="shrink-0 rounded-xl border border-lavender/40 px-4 py-2.5 text-sm font-medium text-gold-dark hover:bg-lavender/10 disabled:opacity-50"
              >
                Search
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sms-customer" className="block text-sm font-medium text-text">
              Customer
            </label>
            <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-center">
              <select
                id="sms-customer"
                value={customerSelectValue}
                onChange={(event) => {
                  const nextId = event.target.value;
                  setCustomerId(nextId);
                  const next = recipients.find((item) => item.id === nextId);
                  setPhone(next?.phone ?? "");
                }}
                disabled={loading || recipients.length === 0}
                className="w-full min-w-0 rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
              >
                {loading ? (
                  <option value="">Loading customers…</option>
                ) : error && recipients.length === 0 ? (
                  <option value="">Could not load customers</option>
                ) : recipients.length === 0 ? (
                  <option value="">No customers yet</option>
                ) : submittedSearch && filteredRecipients.length === 0 ? (
                  <option value="">No matching customers</option>
                ) : (
                  <>
                    <option value="">
                      Choose a customer, or type a number below
                    </option>
                    {filteredRecipients.map((item) => (
                      <option key={item.id} value={item.id}>
                        {formatStaffRecipientLabel(item)}
                      </option>
                    ))}
                  </>
                )}
              </select>
              <CallCustomerButton
                customerId={selected?.id}
                phone={phone.trim() || selected?.phone}
                disabled={!isValidSmsPhone(phone) && !selected?.canText}
                preview={preview}
              />
            </div>
          </div>

          <div>
            <label htmlFor="sms-phone" className="block text-sm font-medium text-text">
              Mobile number
            </label>
            <input
              id="sms-phone"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="(561) 555-0123"
              className="mt-1.5 w-full rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="sms-body" className="block text-sm font-medium text-text">
              Message
            </label>
            <textarea
              id="sms-body"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={5}
              maxLength={STAFF_SMS_MAX_CHARS}
              placeholder="Bella is ready for pickup…"
              className="mt-1.5 w-full resize-none rounded-xl border border-lavender/40 bg-cream px-4 py-2.5 text-sm"
            />
            <p className="mt-1 text-xs text-text-muted">
              {message.trim().length}/{STAFF_SMS_MAX_CHARS} · Sent as “K9 ATELIER: …”
            </p>
          </div>

          {error ? (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={!canSend}
            className="rounded-xl bg-gold px-6 py-2.5 text-sm font-medium text-white hover:bg-gold-dark disabled:opacity-50"
          >
            {sending ? "Sending…" : "Send text"}
          </button>
        </div>
      </form>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-medium text-text">Texts & replies</h3>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={importingPhotos}
              onClick={() => {
                setError(null);
                setImportNote(null);
                setImportingPhotos(true);
                void (async () => {
                  try {
                    if (preview) {
                      setImportNote(
                        "Preview only · live import pulls past Twilio photos into this inbox.",
                      );
                      return;
                    }
                    const response = await fetch(
                      "/api/admin/messages/backfill-photos",
                      { method: "POST", credentials: "include" },
                    );
                    const body = (await response.json()) as {
                      error?: string;
                      imported?: number;
                      updated?: number;
                      skipped?: number;
                      scanned?: number;
                    };
                    if (!response.ok) {
                      throw new Error(
                        body.error ?? "Could not import past photos.",
                      );
                    }
                    const imported = body.imported ?? 0;
                    const updated = body.updated ?? 0;
                    setImportNote(
                      imported + updated === 0
                        ? `Checked ${body.scanned ?? 0} Twilio photo texts. Nothing new to import.`
                        : `Imported ${imported} new · updated ${updated} existing · skipped ${body.skipped ?? 0}.`,
                    );
                    await load();
                  } catch (importError: unknown) {
                    setError(
                      importError instanceof Error
                        ? importError.message
                        : "Could not import past photos.",
                    );
                  } finally {
                    setImportingPhotos(false);
                  }
                })();
              }}
              className="text-sm font-medium text-gold-dark hover:underline disabled:opacity-50"
            >
              {importingPhotos ? "Importing…" : "Import past photos"}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                void load().catch((loadError: unknown) => {
                  setError(
                    loadError instanceof Error
                      ? loadError.message
                      : "Could not refresh texts.",
                  );
                });
              }}
              className="text-sm font-medium text-gold-dark hover:underline"
            >
              Refresh
            </button>
          </div>
        </div>
        {importNote ? (
          <p className="mt-3 text-sm text-text-muted">{importNote}</p>
        ) : null}
        <p role="status" className="empty:hidden mt-2 text-sm text-text-muted">
          {replyStatus}
        </p>
        <label className="mt-3 block text-sm font-medium text-text">
          Search all text history
          <input
            type="search"
            value={inboxSearch}
            onChange={(event) => setInboxSearch(event.target.value)}
            placeholder="Message text, customer, pet, phone, or email"
            className="mt-1 block w-full max-w-md rounded-xl border border-lavender/40 bg-white px-3 py-2"
          />
        </label>
        {searchingInbox ? (
          <p className="mt-3 text-sm text-text-muted" role="status">
            {visibleInbox.length} {visibleInbox.length === 1 ? "result" : "results"} across all dates
          </p>
        ) : (
          <SmsInboxCalendar selected={inboxDate} today={today}
            markedDays={new Set(inboxDays)} onSelect={setInboxDate} />
        )}
        {loading ? (
          <p className="mt-3 text-sm text-text-muted" role="status">Loading texts…</p>
        ) : visibleInbox.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">
            {searchingInbox ? "No matching texts." : `No texts on ${inboxDate}.`}
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {visibleInbox.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-lavender/30 bg-cream px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-text">
                    {item.direction === "outbound" ? "Sent" : "Reply"}
                    {item.petNames
                      ? ` · ${item.petNames} · ${item.customerName}`
                      : ` · ${item.customerName}`}
                    {` · ${item.phone}`}
                  </p>
                  {item.body ? (
                    <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-text-muted">{item.body}</p>
                  ) : null}
                  {item.mediaUrls?.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {item.mediaUrls.map((url) => (
                        <button
                          key={url}
                          type="button"
                          aria-label="View customer photo"
                          aria-haspopup="dialog"
                          onClick={() => {
                            setPhotoSrc(inboxMediaSrc(url, preview));
                            photoDialog.current?.showModal();
                          }}
                          className="block overflow-hidden rounded-xl border border-lavender/40"
                        >
                          <img
                            src={inboxMediaSrc(url, preview)}
                            alt="Customer photo"
                            className="h-36 w-36 object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <p className="mt-2 text-xs text-text-muted">
                    {new Date(item.createdAt).toLocaleString("en-US", { timeZone: SMS_TIME_ZONE })}
                  </p>
                </div>
                <div className="flex flex-wrap items-start justify-end gap-2 sm:shrink-0">
                  <button
                    type="button"
                    disabled={!isValidSmsPhone(item.phone)}
                    onClick={() => openReply(item)}
                    className="rounded-xl border border-lavender/40 px-4 py-2 text-sm font-medium text-text hover:border-gold/40 disabled:opacity-50"
                  >
                    Reply
                  </button>
                  <CallCustomerButton
                    phone={item.phone}
                    label="Call back"
                    disabled={!isValidSmsPhone(item.phone)}
                    preview={preview}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
