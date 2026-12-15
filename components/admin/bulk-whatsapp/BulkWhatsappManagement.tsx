"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  Clock3,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  createBulkWhatsappCampaignAction,
  createBulkWhatsappTemplateAction,
  deleteBulkWhatsappTemplateAction,
  getBulkWhatsappReportAction,
  pauseBulkWhatsappCampaignAction,
  previewBulkWhatsappRecipientsAction,
  sendBulkWhatsappTestAction,
  processBulkWhatsappNextAction,
  resumeBulkWhatsappCampaignAction,
  startBulkWhatsappCampaignAction,
  stopBulkWhatsappCampaignAction,
  updateBulkWhatsappTemplateAction,
} from "@/app/actions/admin/bulk-whatsapp";
import {
  BULK_WHATSAPP_CAMPAIGN_STATUS_LABELS,
  BULK_WHATSAPP_MESSAGE_STATUS_LABELS,
  BULK_WHATSAPP_WEEKDAYS,
  DEFAULT_BULK_WHATSAPP_INTERVAL_SECONDS,
  messageCustomerName,
} from "@/lib/bulk-whatsapp";
import type { BulkWhatsappPageData } from "@/lib/queries/bulk-whatsapp";
import { formatStoredTurkishPhoneDisplay } from "@/lib/phone-utils";

type TemplateItem = BulkWhatsappPageData["templates"][number];
type ReportItem = BulkWhatsappPageData["reportMessages"][number];

interface BulkWhatsappManagementProps {
  data: BulkWhatsappPageData;
}

type SalutationMode = "NONE" | "SAYIN" | "MERHABA";
type ReportStatusFilter = ReportItem["status"] | "ALL";

function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return "-";
  return new Date(value).toLocaleString("tr-TR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function browserShouldSend(campaign: {
  status: string;
  lastProcessedAt?: Date | string | null;
  intervalSeconds?: number;
} | null) {
  if (!campaign || campaign.status !== "RUNNING") return false;
  if (!campaign.lastProcessedAt) return true;
  const intervalMs =
    Math.max(1, campaign.intervalSeconds ?? DEFAULT_BULK_WHATSAPP_INTERVAL_SECONDS) *
    1000;
  return Date.now() - new Date(campaign.lastProcessedAt).getTime() >= intervalMs;
}

function activeGreetingLabel(campaign: {
  salutation: string;
  useCustomerName: boolean;
  appendTimestamp: boolean;
}) {
  const hitap =
    campaign.salutation === "MERHABA"
      ? "Merhaba"
      : campaign.salutation === "SAYIN"
        ? "Sayın"
        : "Hitap yok";
  const name = campaign.useCustomerName ? " + müşteri adı" : "";
  const stamp = campaign.appendTimestamp ? ", zaman damgası açık" : "";
  return `${hitap}${name}${stamp}`;
}

function formatPlanTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} - ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type RecipientPreview = {
  customerName: string;
  phone: string;
  tagLabels: string[];
};

function TagMultiSelect({
  label,
  tags,
  selectedIds,
  blockedIds,
  onChange,
}: {
  label: string;
  tags: { id: string; name: string }[];
  selectedIds: string[];
  blockedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const selectedNames = tags
    .filter((tag) => selectedIds.includes(tag.id))
    .map((tag) => tag.name);

  function toggle(id: string) {
    if (blockedIds.includes(id)) return;
    onChange(
      selectedIds.includes(id)
        ? selectedIds.filter((item) => item !== id)
        : [...selectedIds, id]
    );
  }

  return (
    <div ref={rootRef} className="relative text-sm">
      <span className="mb-1 block font-medium text-gray-700">{label}</span>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-left"
      >
        <span className={`truncate ${selectedNames.length === 0 ? "text-gray-400" : "text-gray-900"}`}>
          {selectedNames.length === 0 ? "Etiket seçin" : selectedNames.join(", ")}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open ? (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {tags.map((tag) => {
            const blocked = blockedIds.includes(tag.id);
            return (
              <label
                key={tag.id}
                className={`flex items-center gap-2 px-3 py-2 ${
                  blocked ? "cursor-not-allowed text-gray-300" : "cursor-pointer hover:bg-gray-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.includes(tag.id)}
                  disabled={blocked}
                  onChange={() => toggle(tag.id)}
                />
                <span>{tag.name}</span>
              </label>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default function BulkWhatsappManagement({ data }: BulkWhatsappManagementProps) {
  const router = useRouter();
  const [templates, setTemplates] = useState(data.templates);
  const [activeCampaign, setActiveCampaign] = useState(data.activeCampaign);
  const [ownsSendLoop, setOwnsSendLoop] = useState(() =>
    browserShouldSend(data.activeCampaign)
  );
  const [reportMessages, setReportMessages] = useState(data.reportMessages);

  const [selectedTemplateId, setSelectedTemplateId] = useState(
    data.templates[0]?.id ?? ""
  );
  const [title, setTitle] = useState("");
  const [messageBody, setMessageBody] = useState(data.templates[0]?.body ?? "");
  const [salutation, setSalutation] = useState<SalutationMode>("NONE");
  const [useCustomerName, setUseCustomerName] = useState(false);
  const [appendTimestamp, setAppendTimestamp] = useState(false);
  const [intervalSeconds, setIntervalSeconds] = useState(
    DEFAULT_BULK_WHATSAPP_INTERVAL_SECONDS
  );
  const [tagFilterIds, setTagFilterIds] = useState<string[]>([]);
  const [tagExcludeIds, setTagExcludeIds] = useState<string[]>([]);
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [recipientPreview, setRecipientPreview] = useState<RecipientPreview[]>([]);
  const [testOpen, setTestOpen] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleFirstDate, setScheduleFirstDate] = useState("");
  const [scheduleFirstTime, setScheduleFirstTime] = useState("10:00");
  const [scheduleDays, setScheduleDays] = useState<string[]>([
    "MON",
    "TUE",
    "WED",
    "THU",
    "FRI",
  ]);
  const [scheduleStartTime, setScheduleStartTime] = useState("09:00");
  const [scheduleEndTime, setScheduleEndTime] = useState("18:00");

  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<TemplateItem | null>(null);
  const [templateTitle, setTemplateTitle] = useState("");
  const [templateBody, setTemplateBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState<ReportStatusFilter>("ALL");
  const [reportTag, setReportTag] = useState("");
  const [recipientListOpen, setRecipientListOpen] = useState(false);
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [changedReportIds, setChangedReportIds] = useState<string[]>([]);
  const [reportUpdatedAt, setReportUpdatedAt] = useState<Date | null>(null);
  const [liveSend, setLiveSend] = useState<{
    name: string;
    success: boolean;
    error: string | null;
  } | null>(null);

  const [isPending, startTransition] = useTransition();
  const processingRef = useRef(false);
  const stopProcessingRef = useRef(false);
  const reportStatusRef = useRef(new Map<string, ReportItem["status"]>());

  useEffect(() => {
    setTemplates(data.templates);
    setActiveCampaign(data.activeCampaign);
    setReportMessages(data.reportMessages);
  }, [data]);

  useEffect(() => {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (template) {
      setMessageBody(template.body);
    }
  }, [selectedTemplateId, templates]);

  useEffect(() => {
    let cancelled = false;
    previewBulkWhatsappRecipientsAction(tagFilterIds, tagExcludeIds).then((result) => {
      if (cancelled) return;
      setRecipientCount(result.count);
      setRecipientPreview(result.recipients);
    });
    return () => {
      cancelled = true;
    };
  }, [tagExcludeIds, tagFilterIds]);

  const applyReport = useCallback((rows: ReportItem[]) => {
    const changed: string[] = [];
    for (const row of rows) {
      const previous = reportStatusRef.current.get(row.id);
      if (previous && previous !== row.status) changed.push(row.id);
      reportStatusRef.current.set(row.id, row.status);
    }
    setReportMessages(rows);
    setReportUpdatedAt(new Date());
    if (changed.length > 0) {
      setChangedReportIds(changed);
      window.setTimeout(() => setChangedReportIds([]), 1800);
    }
  }, []);

  const filteredReport = useMemo(() => {
    return reportMessages.filter((item) => {
      const matchesStatus = reportStatus === "ALL" || item.status === reportStatus;
      const matchesTag = !reportTag || item.tagLabels.includes(reportTag);
      return matchesStatus && matchesTag;
    });
  }, [reportMessages, reportStatus, reportTag]);

  const pullReport = useCallback(async () => {
    const snapshot = await getBulkWhatsappReportAction();
    applyReport(snapshot.messages);
    if (!snapshot.campaign) return;
    const campaign = snapshot.campaign;
    setActiveCampaign((current) =>
      current && current.id === campaign.id
        ? {
            ...current,
            status: campaign.status,
            salutation: campaign.salutation,
            useCustomerName: campaign.useCustomerName,
            appendTimestamp: campaign.appendTimestamp,
            sentCount: campaign.sentCount,
            failedCount: campaign.failedCount,
            totalCount: campaign.totalCount,
            lastProcessedAt: campaign.lastProcessedAt,
            intervalSeconds: campaign.intervalSeconds,
          }
        : current
    );
    if (snapshot.lastMessage) {
      setLiveSend({
        name: snapshot.lastMessage.customerName || "İsimsiz",
        success: snapshot.lastMessage.status === "SENT",
        error:
          snapshot.lastMessage.status === "FAILED"
            ? snapshot.lastMessage.errorMessage
            : null,
      });
    }
  }, [applyReport]);

  const reportLive = useMemo(
    () =>
      activeCampaign?.status === "RUNNING" ||
      activeCampaign?.status === "PAUSED" ||
      activeCampaign?.status === "SCHEDULED" ||
      reportMessages.some((item) => item.status === "SENDING"),
    [activeCampaign?.status, reportMessages]
  );

  const campaignConfig = useMemo(
    () => ({
      title,
      messageBody,
      templateId: selectedTemplateId,
      salutation,
      useCustomerName,
      appendTimestamp,
      intervalSeconds,
      tagFilterIds,
      tagExcludeIds,
      scheduleEnabled,
      scheduleFirstDate,
      scheduleFirstTime,
      scheduleDays,
      scheduleStartTime,
      scheduleEndTime,
    }),
    [
      title,
      messageBody,
      selectedTemplateId,
      salutation,
      useCustomerName,
      appendTimestamp,
      intervalSeconds,
      tagFilterIds,
      tagExcludeIds,
      scheduleEnabled,
      scheduleFirstDate,
      scheduleFirstTime,
      scheduleDays,
      scheduleStartTime,
      scheduleEndTime,
    ]
  );

  const runProcessingLoop = useCallback(
    async (campaignId: string) => {
      if (processingRef.current) return;
      processingRef.current = true;
      stopProcessingRef.current = false;

      while (!stopProcessingRef.current) {
        let result: Awaited<ReturnType<typeof processBulkWhatsappNextAction>>;
        try {
          result = await processBulkWhatsappNextAction(campaignId);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          continue;
        }
        if (!result.ok) {
          setError(result.error ?? "Gönderim hatası");
          break;
        }

        if (result.waitingSchedule) {
          setInfo("Planlanan zaman penceresi dışında — beklemede");
          await new Promise((resolve) => setTimeout(resolve, 30_000));
          continue;
        }

        if ("waitingInterval" in result && result.waitingInterval) {
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              result.waitMs ??
                Math.max(1, intervalSeconds) * 1000
            )
          );
          continue;
        }

        setActiveCampaign((current) =>
          current
            ? {
                ...current,
                status: result.status ?? current.status,
                sentCount: result.sentCount ?? current.sentCount,
                failedCount: result.failedCount ?? current.failedCount,
                totalCount: result.totalCount ?? current.totalCount,
                lastProcessedAt: new Date(),
              }
            : current
        );

        if ("lastMessage" in result && result.lastMessage) {
          setLiveSend({
            name: result.lastMessage.customerName || "İsimsiz",
            success: result.lastMessage.success,
            error: result.lastMessage.error,
          });
        }

        try {
          await pullReport();
        } catch {
          // Gönderim sürer; sonraki tur raporu yeniler.
        }

        if (result.done) {
          setInfo("Gönderim tamamlandı");
          router.refresh();
          break;
        }

        await new Promise((resolve) =>
          setTimeout(
            resolve,
            result.waitMs ??
              Math.max(1, intervalSeconds) * 1000
          )
        );
      }

      processingRef.current = false;
      router.refresh();
    },
    [intervalSeconds, pullReport, router]
  );

  useEffect(() => {
    if (!reportLive) return;
    let cancelled = false;
    const pull = async () => {
      if (document.hidden) return;
      try {
        if (!cancelled) await pullReport();
      } catch {
        // Sonraki turda yeniden dener.
      }
    };
    void pull();
    const timer = window.setInterval(() => void pull(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pullReport, reportLive]);

  useEffect(() => {
    if (ownsSendLoop && activeCampaign?.status === "RUNNING" && activeCampaign.id) {
      void runProcessingLoop(activeCampaign.id);
    } else {
      stopProcessingRef.current = true;
    }
  }, [activeCampaign?.id, activeCampaign?.status, ownsSendLoop, runProcessingLoop]);

  function openCreateTemplate() {
    setEditingTemplate(null);
    setTemplateTitle("");
    setTemplateBody("");
    setTemplateModalOpen(true);
  }

  function openEditTemplate(template: TemplateItem) {
    setEditingTemplate(template);
    setTemplateTitle(template.title);
    setTemplateBody(template.body);
    setTemplateModalOpen(true);
  }

  function handleSaveTemplate() {
    setError(null);
    const formData = new FormData();
    if (editingTemplate) formData.set("id", editingTemplate.id);
    formData.set("title", templateTitle);
    formData.set("body", templateBody);

    startTransition(async () => {
      const result = editingTemplate
        ? await updateBulkWhatsappTemplateAction(formData)
        : await createBulkWhatsappTemplateAction(formData);

      if (result.error) {
        setError(result.error);
        return;
      }

      setTemplateModalOpen(false);
      router.refresh();
    });
  }

  function handleDeleteTemplate(template: TemplateItem) {
    if (!window.confirm(`"${template.title}" şablonu silinsin mi?`)) return;
    setError(null);
    startTransition(async () => {
      const result = await deleteBulkWhatsappTemplateAction(template.id);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function chooseIncludedTags(ids: string[]) {
    setTagFilterIds(ids);
    setTagExcludeIds((current) => current.filter((id) => !ids.includes(id)));
  }

  function chooseExcludedTags(ids: string[]) {
    setTagExcludeIds(ids);
    setTagFilterIds((current) => current.filter((id) => !ids.includes(id)));
  }

  function removeIncludedTag(id: string) {
    setTagFilterIds((current) => current.filter((item) => item !== id));
  }

  function removeExcludedTag(id: string) {
    setTagExcludeIds((current) => current.filter((item) => item !== id));
  }

  function handleTestSend() {
    setTestNotice(null);
    setError(null);
    startTransition(async () => {
      const result = await sendBulkWhatsappTestAction({
        phone: testPhone,
        messageBody,
        salutation,
        appendTimestamp,
        useCustomerName,
      });
      if (result.error) {
        setTestNotice(result.error);
        return;
      }
      setTestNotice("Test mesajı gönderildi");
    });
  }

  function toggleScheduleDay(dayId: string) {
    setScheduleDays((current) =>
      current.includes(dayId)
        ? current.filter((id) => id !== dayId)
        : [...current, dayId]
    );
  }

  function handleCreateAndStart(startImmediately: boolean) {
    setError(null);
    setInfo(null);
    startTransition(async () => {
      const created = await createBulkWhatsappCampaignAction(campaignConfig);
      if (created.error || !created.campaignId) {
        setError(created.error ?? "Kampanya oluşturulamadı");
        return;
      }

      if (startImmediately && !scheduleEnabled) {
        setOwnsSendLoop(true);
        await startBulkWhatsappCampaignAction(created.campaignId);
      }

      setActiveCampaign({
        id: created.campaignId,
        title: campaignConfig.title || "Toplu WhatsApp",
        messageBody: campaignConfig.messageBody,
        salutation: campaignConfig.salutation,
        appendTimestamp: campaignConfig.appendTimestamp,
        useCustomerName: campaignConfig.useCustomerName,
        intervalSeconds: campaignConfig.intervalSeconds,
        status: startImmediately && !scheduleEnabled ? "RUNNING" : created.status ?? "DRAFT",
        tagFilterIds: campaignConfig.tagFilterIds,
        tagExcludeIds: campaignConfig.tagExcludeIds,
        scheduleEnabled: campaignConfig.scheduleEnabled,
        scheduleFirstDate: campaignConfig.scheduleFirstDate
          ? new Date(campaignConfig.scheduleFirstDate)
          : null,
        scheduleFirstTime: campaignConfig.scheduleFirstTime,
        scheduleDays: campaignConfig.scheduleDays,
        scheduleStartTime: campaignConfig.scheduleStartTime,
        scheduleEndTime: campaignConfig.scheduleEndTime,
        totalCount: recipientCount ?? 0,
        sentCount: 0,
        failedCount: 0,
        lastProcessedAt: null,
        createdAt: new Date(),
      });

      setInfo(
        scheduleEnabled && !startImmediately
          ? "Kampanya planlandı — zaman penceresinde otomatik başlayacak"
          : "Gönderim başlatıldı"
      );
      router.refresh();
    });
  }

  function handlePause() {
    if (!activeCampaign) return;
    stopProcessingRef.current = true;
    setOwnsSendLoop(false);
    startTransition(async () => {
      await pauseBulkWhatsappCampaignAction(activeCampaign.id);
      setActiveCampaign({ ...activeCampaign, status: "PAUSED" });
      router.refresh();
    });
  }

  function handleResume() {
    if (!activeCampaign) return;
    setOwnsSendLoop(true);
    startTransition(async () => {
      await resumeBulkWhatsappCampaignAction(activeCampaign.id);
      setActiveCampaign({ ...activeCampaign, status: "RUNNING" });
      router.refresh();
    });
  }

  function handleStop() {
    if (!activeCampaign) return;
    stopProcessingRef.current = true;
    setOwnsSendLoop(false);
    startTransition(async () => {
      await stopBulkWhatsappCampaignAction(activeCampaign.id);
      setActiveCampaign({ ...activeCampaign, status: "STOPPED" });
      router.refresh();
    });
  }

  const canControl =
    activeCampaign &&
    ["RUNNING", "PAUSED", "SCHEDULED", "DRAFT"].includes(activeCampaign.status);

  return (
    <div className="space-y-6 pb-8">
      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Toplu Mesaj (WhatsApp)</h1>
            <p className="text-sm text-gray-500">
              WAHA bildirim hattı ile müşterilere toplu WhatsApp gönderimi
            </p>
          </div>
        </div>
      </div>

      {(error || info) && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            error
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {error ?? info}
        </div>
      )}

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h2 className="font-semibold text-gray-900">Mesaj Şablonları</h2>
            <p className="text-xs text-gray-500">Son eklenen en üstte</p>
          </div>
          <button
            type="button"
            onClick={openCreateTemplate}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Ekle
          </button>
        </div>
        <div className="divide-y divide-gray-100">
          {templates.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">Henüz şablon yok</p>
          ) : (
            templates.map((template) => (
              <div
                key={template.id}
                className="flex flex-wrap items-start justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900">{template.title}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-gray-600">{template.body}</p>
                  <p className="mt-1 text-xs text-gray-400">
                    {formatDateTime(template.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(template.id);
                      setMessageBody(template.body);
                      setTitle(template.title);
                    }}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                  >
                    Seç
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditTemplate(template)}
                    className="rounded-lg border border-gray-200 p-2 text-gray-600 hover:bg-gray-50"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(template)}
                    className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-gray-900">Gönderim Ayarları</h2>
          <div className="mt-4 space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Kampanya başlığı</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Şablon</span>
              <select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              >
                <option value="">Özel mesaj</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">Mesaj</span>
              <textarea
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                rows={8}
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
                placeholder="##MÜŞTERİADI-SOYADI## değişkeni kullanılabilir"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-gray-700">Hitap</span>
                <select
                  value={salutation}
                  onChange={(e) => setSalutation(e.target.value as SalutationMode)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2"
                >
                  <option value="NONE">Yok</option>
                  <option value="SAYIN">Sayın Ad Soyad,</option>
                  <option value="MERHABA">Merhaba Ad Soyad,</option>
                </select>
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={useCustomerName}
                  onChange={(e) => setUseCustomerName(e.target.checked)}
                />
                Müşteri adını kullan
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={appendTimestamp}
                  onChange={(e) => setAppendTimestamp(e.target.checked)}
                />
                Zaman damgası ekle
              </label>
            </div>
            {useCustomerName ? (
              <p className="text-xs text-gray-500">
                Gönderimde müşteri kaydındaki ad soyad yazılır: Merhaba Ad Soyad,
                Ad yoksa, yalnızca telefon varsa veya kayıt adı Misafir ise hitap Merhaba, olur.
              </p>
            ) : null}

            <label className="block text-sm">
              <span className="mb-1 block font-medium text-gray-700">
                Mesaj gönderim aralığı (saniye)
              </span>
              <input
                type="number"
                min={1}
                max={3600}
                value={intervalSeconds}
                onChange={(e) =>
                  setIntervalSeconds(
                    Number(e.target.value) || DEFAULT_BULK_WHATSAPP_INTERVAL_SECONDS
                  )
                }
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              />
              <span className="mt-1 block text-xs text-gray-500">
                Varsayılan 60 saniye. Sunucu da bu aralığı zorunlu tutar; daha sık
                mesaj gitmez.
              </span>
            </label>

          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Clock3 className="h-4 w-4 text-gray-500" />
              <h2 className="font-semibold text-gray-900">Otomatik Gönderim Planlaması</h2>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={scheduleEnabled}
                onChange={(e) => setScheduleEnabled(e.target.checked)}
              />
              Planlamayı etkinleştir
            </label>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">İlk gönderim tarihi</span>
                <input
                  type="date"
                  value={scheduleFirstDate}
                  onChange={(e) => setScheduleFirstDate(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">İlk gönderim saati</span>
                <input
                  type="time"
                  value={scheduleFirstTime}
                  onChange={(e) => setScheduleFirstTime(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">Başlama</span>
                <input
                  type="time"
                  value={scheduleStartTime}
                  onChange={(e) => setScheduleStartTime(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">Bitiş</span>
                <input
                  type="time"
                  value={scheduleEndTime}
                  onChange={(e) => setScheduleEndTime(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {BULK_WHATSAPP_WEEKDAYS.map((day) => (
                <label
                  key={day.id}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    scheduleDays.includes(day.id)
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 bg-gray-50 text-gray-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={scheduleDays.includes(day.id)}
                    onChange={() => toggleScheduleDay(day.id)}
                  />
                  {day.label}
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-gray-900">Gönderim Kontrolü</h2>
            {activeCampaign ? (
              <div className="mt-3 rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
                <p className="font-semibold text-gray-900">{activeCampaign.title}</p>
                <p className="mt-1">
                  Durum:{" "}
                  {BULK_WHATSAPP_CAMPAIGN_STATUS_LABELS[activeCampaign.status]}
                </p>
                <p>
                  İlerleme: {activeCampaign.sentCount}/{activeCampaign.totalCount} gönderildi,{" "}
                  {activeCampaign.failedCount} hatalı
                </p>
                <p>Düzen: {activeGreetingLabel(activeCampaign)}</p>
                {activeCampaign.status === "RUNNING" ? (
                  <p className="mt-1 font-medium text-emerald-800">
                    {ownsSendLoop
                      ? "Bu sekmeden gönderiliyor."
                      : "Sunucuda gönderiliyor. Sayaç birkaç saniyede bir yenilenir."}
                  </p>
                ) : null}
                {liveSend ? (
                  <p className="mt-1">
                    Son işlem: {liveSend.success ? "gitti" : "gitmedi"} — {liveSend.name}
                    {liveSend.error ? ` (${liveSend.error})` : ""}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 text-sm text-gray-500">Aktif kampanya yok</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isPending || !messageBody.trim()}
                onClick={() => {
                  setTestNotice(null);
                  setTestOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
              >
                Test gönderimi
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleCreateAndStart(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                Gönder
              </button>
              {scheduleEnabled ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleCreateAndStart(false)}
                  className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                >
                  Planla
                </button>
              ) : null}
              <button
                type="button"
                disabled={!canControl || activeCampaign?.status !== "RUNNING" || isPending}
                onClick={handlePause}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 disabled:opacity-60"
              >
                <Pause className="h-4 w-4" />
                Duraklat
              </button>
              <button
                type="button"
                disabled={!canControl || activeCampaign?.status !== "PAUSED" || isPending}
                onClick={handleResume}
                className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 disabled:opacity-60"
              >
                <Play className="h-4 w-4" />
                Devam
              </button>
              <button
                type="button"
                disabled={!canControl || isPending}
                onClick={handleStop}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-60"
              >
                <Square className="h-4 w-4" />
                Dur
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-gray-900">Gönderim Listesi</h2>
        <p className="mt-1 text-sm text-gray-500">
          Önce dahil etiketlerdeki müşterilerin tamamı listeye alınır. Birden fazla dahil
          etiket seçilirse, bunlardan herhangi birine sahip olan herkes girer. Hariç etiket
          seçilince o etikete sahip olanlar listeden çıkar. Örneğin 2025 dahil, 2026 hariç
          ise önce 2025 müşterilerinin tamamı eklenir, ardından 2026 etiketi olanlar düşer.
          Dahil boşsa tüm telefonlu müşteriler alınır. KARA LİSTE etiketi olanlar girmez.
        </p>
        <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Seçilen etiketler
          </p>
          {tagFilterIds.length + tagExcludeIds.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500">Etiket seçilmedi</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {tagFilterIds.map((id) => {
                const tag = data.tags.find((item) => item.id === id);
                if (!tag) return null;
                return (
                  <span
                    key={`in-${id}`}
                    className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-900"
                  >
                    {tag.name}
                    <button
                      type="button"
                      onClick={() => removeIncludedTag(id)}
                      className="rounded-full p-0.5 hover:bg-sky-200"
                      aria-label={`${tag.name} dahil seçimini kaldır`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
              {tagExcludeIds.map((id) => {
                const tag = data.tags.find((item) => item.id === id);
                if (!tag) return null;
                return (
                  <span
                    key={`out-${id}`}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-medium text-rose-900"
                  >
                    Hariç: {tag.name}
                    <button
                      type="button"
                      onClick={() => removeExcludedTag(id)}
                      className="rounded-full p-0.5 hover:bg-rose-200"
                      aria-label={`${tag.name} hariç seçimini kaldır`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <TagMultiSelect
            label="Dahil olan etiketler"
            tags={data.tags}
            selectedIds={tagFilterIds}
            blockedIds={tagExcludeIds}
            onChange={chooseIncludedTags}
          />
          <TagMultiSelect
            label="Hariç olan etiketler"
            tags={data.tags}
            selectedIds={tagExcludeIds}
            blockedIds={tagFilterIds}
            onChange={chooseExcludedTags}
          />
        </div>
        <div className="mt-3 rounded-xl border border-gray-200">
          <button
            type="button"
            aria-expanded={recipientListOpen}
            onClick={() => setRecipientListOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span className="text-sm font-medium text-gray-900">
              Liste · {recipientCount ?? "…"} kişi
              {tagFilterIds.length === 0 ? " · tüm telefonlu müşteriler" : ""}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${
                recipientListOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {recipientListOpen ? (
            <div className="max-h-96 overflow-auto border-t border-gray-100">
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-3 py-2">Sıra</th>
                    <th className="px-3 py-2">Müşteri</th>
                    <th className="px-3 py-2">Telefon</th>
                    <th className="px-3 py-2">Etiketler</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {recipientPreview.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-gray-500">
                        Bu etiketlere uyan telefonlu müşteri yok
                      </td>
                    </tr>
                  ) : (
                    recipientPreview.map((recipient, index) => (
                      <tr key={`${recipient.phone}-${index}`}>
                        <td className="px-3 py-2 text-gray-500">{index + 1}</td>
                        <td className="px-3 py-2 font-medium text-gray-900">
                          {messageCustomerName(recipient.customerName, true) || "İsimsiz"}
                        </td>
                        <td className="px-3 py-2 text-gray-700">
                          {formatStoredTurkishPhoneDisplay(recipient.phone)}
                        </td>
                        <td className="px-3 py-2 text-gray-600">
                          {recipient.tagLabels.join(", ") || "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {recipientCount != null && recipientCount > recipientPreview.length ? (
                <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">
                  İlk {recipientPreview.length} kişi gösteriliyor. İsimli kayıtlar önde.
                  Gönderim {recipientCount} kişinin tamamına bu sırayla gider.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900">Gönderim Raporu</h2>
            <p className="text-xs text-gray-500">
              {reportLive ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Canlı
                </span>
              ) : null}
              {reportUpdatedAt
                ? `${reportLive ? " · " : ""}Son güncelleme ${formatDateTime(reportUpdatedAt)}`
                : ""}
            </p>
          </div>
          {liveSend ? (
            <p
              className={`mt-2 rounded-xl px-3 py-2 text-sm ${
                liveSend.success
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-red-50 text-red-800"
              }`}
            >
              {liveSend.success ? "Gitti" : "Gitmedi"}: {liveSend.name}
              {liveSend.error ? ` — ${liveSend.error}` : ""}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <select
              value={reportStatus}
              onChange={(e) => setReportStatus(e.target.value as ReportStatusFilter)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
            >
              <option value="ALL">Tüm durumlar</option>
              <option value="PENDING">Beklemede</option>
              <option value="SENDING">Gönderiliyor</option>
              <option value="SENT">Gönderildi</option>
              <option value="FAILED">Hatalı</option>
              <option value="CANCELLED">İptal</option>
            </select>
            <select
              value={reportTag}
              onChange={(e) => setReportTag(e.target.value)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm"
            >
              <option value="">Tüm etiketler</option>
              {data.tags.map((tag) => (
                <option key={tag.id} value={tag.name}>
                  {tag.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3">Müşteri</th>
                <th className="px-4 py-3">Telefon</th>
                <th className="px-4 py-3">Etiketler</th>
                <th className="px-4 py-3">Durum</th>
                <th className="px-4 py-3">Kampanya</th>
                <th className="px-4 py-3">Mesaj</th>
                <th className="px-4 py-3">Tarih</th>
                <th className="px-4 py-3">Planlanan gönderim zamanı</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredReport.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                    Kayıt yok
                  </td>
                </tr>
              ) : (
                filteredReport.map((item) => {
                  const open = openReportId === item.id;
                  const changed = changedReportIds.includes(item.id);
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setOpenReportId(open ? null : item.id)}
                      className={`cursor-pointer ${
                        changed ? "bg-emerald-50" : open ? "bg-gray-50" : "hover:bg-gray-50"
                      }`}
                    >
                      <td className="px-4 py-3 font-medium text-gray-900">
                        <span className="inline-flex items-center gap-1">
                          <ChevronDown
                            className={`h-3.5 w-3.5 text-gray-400 transition-transform ${
                              open ? "rotate-180" : ""
                            }`}
                          />
                          {item.customerName || "İsimsiz"}
                        </span>
                        {open ? (
                          <p className="mt-2 max-w-md whitespace-pre-wrap text-xs font-normal text-gray-600">
                            {item.renderedBody || "Mesaj henüz oluşmadı"}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-gray-700">
                        {formatStoredTurkishPhoneDisplay(item.phone)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {item.tagLabels.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            item.status === "SENT"
                              ? "font-medium text-emerald-700"
                              : item.status === "FAILED"
                                ? "font-medium text-red-700"
                                : item.status === "SENDING"
                                  ? "font-medium text-amber-700"
                                  : "text-gray-700"
                          }
                        >
                          {BULK_WHATSAPP_MESSAGE_STATUS_LABELS[item.status]}
                        </span>
                        {item.status === "FAILED" && item.errorMessage
                          ? ` (${item.errorMessage})`
                          : ""}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{item.campaign.title}</td>
                      <td className="max-w-xs px-4 py-3 text-gray-600">
                        <p className={open ? "whitespace-pre-wrap" : "line-clamp-2 whitespace-pre-wrap"}>
                          {item.renderedBody}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {formatDateTime(item.sentAt ?? item.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-800">
                        {item.campaign.scheduleEnabled &&
                        (item.status === "PENDING" || item.status === "SENDING")
                          ? formatPlanTime(item.plannedAt)
                          : "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {testOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900">Test gönderimi</h3>
            <p className="mt-1 text-sm text-gray-500">
              Hazırlanan mesajdan 1 adet, yazdığınız WhatsApp numarasına gider. Müşteri
              adını kullan açıksa hitap, bu numaradaki kayıtlı ad soyad olur.
            </p>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block font-medium text-gray-700">WhatsApp numarası</span>
              <input
                value={testPhone}
                onChange={(event) => setTestPhone(event.target.value)}
                placeholder="05xx xxx xx xx"
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              />
            </label>
            {testNotice ? (
              <p className="mt-3 text-sm text-gray-700">{testNotice}</p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTestOpen(false)}
                className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700"
              >
                Kapat
              </button>
              <button
                type="button"
                disabled={isPending || !testPhone.trim()}
                onClick={handleTestSend}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {isPending ? "Gönderiliyor" : "Gönder"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {templateModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-gray-900">
              {editingTemplate ? "Şablonu Düzelt" : "Yeni Şablon"}
            </h3>
            <div className="mt-4 space-y-3">
              <input
                value={templateTitle}
                onChange={(e) => setTemplateTitle(e.target.value)}
                placeholder="Başlık"
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              />
              <textarea
                value={templateBody}
                onChange={(e) => setTemplateBody(e.target.value)}
                rows={8}
                placeholder="Mesaj"
                className="w-full rounded-xl border border-gray-200 px-3 py-2"
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="rounded-xl border border-gray-200 px-4 py-2 text-sm"
              >
                İptal
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={handleSaveTemplate}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Kaydet
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
