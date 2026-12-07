"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Phone,
  Share2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { submitBooking, type BookingActionState } from "@/app/actions/booking";
import {
  localeToBcp47,
  monthLabelForLocale,
  weekdayLabelsForLocale,
} from "@/lib/i18n/locale-display";
import { getMemberBookingBenefitsAction } from "@/app/actions/member-booking-benefits";
import type { PreReservationMemberBenefits } from "@/components/PreReservationModal";
import FloatingPanel from "@/components/FloatingPanel";
import {
  HolidayCalendarLegend,
  HolidayMarker,
  holidayDayTitle,
} from "@/components/calendar/HolidayMarker";
import GuestPicker from "@/components/GuestPicker";
import { useIsMobile } from "@/hooks/use-is-mobile";
import PreReservationModal, {
  type PreReservationSubmitPayload,
} from "@/components/PreReservationModal";
import ReservationPriceSummary, {
  getReservationGrandTotal,
} from "@/components/ReservationPriceSummary";
import {
  convertCurrencyAmount,
  convertNullableCurrencyAmount,
  type PublicExchangeRates,
} from "@/lib/currency-conversion";
import {
  currencySymbol,
  preferredDisplayCurrency,
} from "@/lib/i18n/display-currency";
import { useVillaStaySelection } from "@/components/villa-detail/VillaStaySelectionContext";
import { canSelectStayDay } from "@/lib/booking-calendar-selection";
import {
  formatTurkishPhoneDisplay,
  normalizeStoredTurkishPhone,
  normalizeTurkishPhoneDigits,
} from "@/lib/phone-utils";
import {
  VILLA_STAY_RESUME_REQUEST_PARAM,
} from "@/lib/villa-stay-url-params";
import { computePrepaymentAmount } from "@/lib/booking-form-details";
import {
  emptyStayPeriodFees,
  type HeatedPoolOption,
  type PoolHeatingSelections,
  type StayFeeSelections,
  type StayPeriodFees,
} from "@/lib/stay-period-fees";
import {
  buildStayQuoteDayMap,
  computeStayQuote,
} from "@/lib/stay-quote";
import { buildVillaReservationShareText } from "@/lib/villa-reservation-share";
import {
  getPublicVillaDayVisualStyle,
  resolveVillaDayVisualFromMap,
} from "@/lib/villa-period-day-visual";
import {
  buildMonthGrid,
  compareDates,
  parseDateKey,
  todayDate,
  toDateKey,
} from "@/lib/villa-period-calendar";
import {
  isDateKeyInRange,
  offsetDateKey,
} from "@/lib/villa-period-selection";
import { ownerApprovedChildGuestNoticeVisible } from "@/lib/villa-child-owner-approval";

interface BookingFormProps {
  villaId: string;
  maxGuests: number;
  baseCapacity: number;
  extraCapacity: number;
  pricePerNight: number | null;
  companyPhone?: string;
  brandName?: string;
  exchangeRates: PublicExchangeRates;
  heatedPools?: HeatedPoolOption[];
  bookingAccessToken?: string;
  /** Üye girişinden dönüşte talep modalını otomatik aç */
  resumeBookingRequest?: boolean;
  /** WhatsApp teklif linkindeki sadakat indirimi */
  guestOffer?: { rate: number; label: string } | null;
  guestOfferToken?: string;
  /** Linkteki telefondan üye / müşteri kartı */
  offerGuest?: {
    fullName: string;
    email: string;
    phone: string;
  } | null;
  villaSummary: {
    name: string;
    slug: string;
    code: string;
    image: string;
    guests: number;
    bedrooms: number;
    bathrooms: number;
  };
  allowPrepaymentOption?: boolean;
  allowFullPaymentOption?: boolean;
  calendarDays?: Array<{
    date: string;
    occupancyStatus: string;
    occupancyCheckIn?: boolean | null;
    availability?: string;
    nightlyPrice: number;
    nightlyPriceWithoutCommission?: number | null;
    discountedNightlyPrice?: number | null;
    nightlyPriceCurrency?: string;
    currency?: string;
    minStayNights?: number | null;
    prepaymentRate?: number | null;
    cleaningFee?: number | null;
    cleaningFeeCurrency?: string;
    cleaningDayCount?: number | null;
    damageDeposit?: number | null;
    damageDepositCurrency?: string;
    petCleaningFee?: number | null;
    petCleaningFeeCurrency?: string;
    petDamageDeposit?: number | null;
    petDamageDepositCurrency?: string;
    underfloorHeatingFee?: number | null;
    underfloorHeatingFeeCurrency?: string;
    extraBedFee?: number | null;
    extraBedFeeCurrency?: string;
    poolHeatingPrivateFee?: number | null;
    poolHeatingPrivateFeeCurrency?: string;
    poolHeatingIndoorFee?: number | null;
    poolHeatingIndoorFeeCurrency?: string;
    poolHeatingKidsFee?: number | null;
    poolHeatingKidsFeeCurrency?: string;
    price?: number;
  }>;
}

const initialState: BookingActionState = {};

function formatBookingDate(dateKey: string, locale: string) {
  const date = parseDateKey(dateKey);
  const bcp47 = localeToBcp47(locale);
  const day = date.getDate();
  const year = date.getFullYear();
  const month = date
    .toLocaleDateString(bcp47, { month: "long" })
    .toLocaleUpperCase(bcp47);
  const weekday = date
    .toLocaleDateString(bcp47, { weekday: "long" })
    .toLocaleUpperCase(bcp47);
  return `${day} ${month} ${year} ${weekday}`;
}

function formatCompanyPhoneDisplay(phone: string) {
  const digits = normalizeTurkishPhoneDigits(phone);
  if (digits.length !== 10) {
    return phone.trim() || formatTurkishPhoneDisplay(phone);
  }
  return `+90 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
}

function guestSummary(
  counts: { adults: number; children: number; babies: number; pets: number },
  allowPets: boolean,
  labels: {
    adults: string;
    children: string;
    babies: string;
    pets: string;
  }
) {
  const base = `${counts.adults} ${labels.adults}, ${counts.children} ${labels.children}, ${counts.babies} ${labels.babies}`;
  if (!allowPets) return base;
  return `${base}, ${counts.pets} ${labels.pets}`;
}

export default function BookingForm({
  villaId,
  maxGuests,
  baseCapacity,
  extraCapacity,
  pricePerNight,
  companyPhone = "",
  brandName = "Wings Tatil",
  exchangeRates,
  heatedPools = [],
  bookingAccessToken,
  resumeBookingRequest = false,
  guestOffer = null,
  guestOfferToken = "",
  offerGuest = null,
  villaSummary,
  calendarDays = [],
  allowPrepaymentOption = true,
  allowFullPaymentOption = false,
}: BookingFormProps) {
  const locale = useLocale();
  const t = useTranslations("villa");
  const tHome = useTranslations("home");
  const tCommon = useTranslations("common");
  const [state, formAction, pending] = useActionState(submitBooking, initialState);
  const [modalOpen, setModalOpen] = useState(false);
  const [memberBenefits, setMemberBenefits] =
    useState<PreReservationMemberBenefits | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [minStayInfoVisible, setMinStayInfoVisible] = useState(false);
  const [feeSelections, setFeeSelections] = useState<StayFeeSelections>({});
  const [poolHeatingSelections, setPoolHeatingSelections] =
    useState<PoolHeatingSelections>({});
  const {
    checkIn,
    checkOut,
    pendingStart,
    hoverDate,
    guests,
    datesOpen,
    guestsOpen,
    occupancyMap,
    checkInDateKeys,
    previewStart,
    previewEnd,
    previewNights,
    previewRangeBlocked,
    allowPets,
    setGuests,
    setDatesOpen,
    setGuestsOpen,
    setHoverDate,
    selectDay,
    openDatePicker,
  } = useVillaStaySelection();

  const quoteDaysMap = useMemo(
    () => buildStayQuoteDayMap(calendarDays, exchangeRates),
    [calendarDays, exchangeRates]
  );

  const quote = useMemo(() => {
    if (!checkIn || !checkOut || checkIn === checkOut) return null;
    return computeStayQuote(checkIn, checkOut, quoteDaysMap);
  }, [checkIn, checkOut, quoteDaysMap]);

  useEffect(() => {
    if (!quote?.belowMinStay || quote.minStayNights == null) {
      setMinStayInfoVisible(false);
      return;
    }
    setMinStayInfoVisible(true);
    const timer = window.setTimeout(() => setMinStayInfoVisible(false), 3000);
    return () => window.clearTimeout(timer);
  }, [checkIn, checkOut, quote?.belowMinStay, quote?.minStayNights]);

  const periodFees = useMemo<StayPeriodFees>(() => {
    if (!checkIn) return emptyStayPeriodFees();
    const day = calendarDays.find((item) => item.date === checkIn);
    if (!day) return emptyStayPeriodFees();
    const toTl = (
      amount: number | null | undefined,
      currency: string | undefined
    ) => convertNullableCurrencyAmount(amount, currency, "TL", exchangeRates);
    return {
      cleaningFee: toTl(day.cleaningFee, day.cleaningFeeCurrency),
      damageDeposit: toTl(day.damageDeposit, day.damageDepositCurrency),
      petCleaningFee: toTl(
        day.petCleaningFee,
        day.petCleaningFeeCurrency
      ),
      petDamageDeposit: toTl(
        day.petDamageDeposit,
        day.petDamageDepositCurrency
      ),
      underfloorHeatingFee: toTl(
        day.underfloorHeatingFee,
        day.underfloorHeatingFeeCurrency
      ),
      extraBedFee: toTl(day.extraBedFee, day.extraBedFeeCurrency),
      poolHeatingPrivateFee: toTl(
        day.poolHeatingPrivateFee,
        day.poolHeatingPrivateFeeCurrency
      ),
      poolHeatingIndoorFee: toTl(
        day.poolHeatingIndoorFee,
        day.poolHeatingIndoorFeeCurrency
      ),
      poolHeatingKidsFee: toTl(
        day.poolHeatingKidsFee,
        day.poolHeatingKidsFeeCurrency
      ),
    };
  }, [calendarDays, checkIn, exchangeRates]);

  const heatedPoolsInTl = useMemo<HeatedPoolOption[]>(
    () =>
      heatedPools.map((pool) => ({
        ...pool,
        periods: pool.periods.map((period) => ({
          ...period,
          heatingFee: convertNullableCurrencyAmount(
            period.heatingFee,
            period.heatingFeeCurrency,
            "TL",
            exchangeRates
          ),
          heatingFeeCurrency: "TL",
        })),
      })),
    [exchangeRates, heatedPools]
  );

  const pricingTotals = useMemo(() => {
    if (!quote?.valid) return null;
    return getReservationGrandTotal(
      quote,
      periodFees,
      guests.pets,
      feeSelections,
      {
        adults: guests.adults,
        children: guests.children,
        baseCapacity,
        heatedPools: heatedPoolsInTl,
        poolHeatingSelections,
        checkIn,
        checkOut,
      }
    );
  }, [
    quote,
    periodFees,
    guests.pets,
    guests.adults,
    guests.children,
    feeSelections,
    poolHeatingSelections,
    heatedPoolsInTl,
    baseCapacity,
    checkIn,
    checkOut,
  ]);

  const memberDiscountAmount = memberBenefits?.autoDiscount?.amount ?? 0;
  const memberDiscountLabel = memberBenefits?.autoDiscount?.label ?? "";
  const offerDiscountAmount =
    guestOffer && quote?.valid
      ? Math.round((quote.accommodationTotal * guestOffer.rate) / 100)
      : 0;
  const shownDiscount = Math.max(memberDiscountAmount, offerDiscountAmount);
  const shownDiscountLabel =
    memberDiscountAmount > offerDiscountAmount
      ? memberDiscountLabel
      : guestOffer?.label || memberDiscountLabel;

  const displayTotals = useMemo(() => {
    if (!pricingTotals || !quote?.valid) return null;
    if (shownDiscount <= 0) return pricingTotals;
    const prepaymentAmount =
      computePrepaymentAmount(
        quote.accommodationTotal,
        0,
        quote.prepaymentRate,
        shownDiscount,
        pricingTotals.prepaymentAmount
      ) ?? pricingTotals.prepaymentAmount;
    const grandTotal = Math.max(0, pricingTotals.grandTotal - shownDiscount);
    return {
      ...pricingTotals,
      grandTotal,
      prepaymentAmount,
      checkInPayment: Math.max(0, grandTotal - prepaymentAmount),
    };
  }, [shownDiscount, pricingTotals, quote]);

  useEffect(() => {
    if (!quote?.valid || quote.accommodationTotal <= 0) {
      setMemberBenefits(null);
      return;
    }
    let cancelled = false;
    void getMemberBookingBenefitsAction(quote.accommodationTotal).then(
      (benefits) => {
        if (!cancelled) setMemberBenefits(benefits);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [quote?.valid, quote?.accommodationTotal]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFeeSelections({});
    setPoolHeatingSelections({});
  }, [checkIn, checkOut]);

  const rootRef = useRef<HTMLDivElement>(null);
  const dateAnchorRef = useRef<HTMLButtonElement>(null);
  const datePanelRef = useRef<HTMLDivElement>(null);
  const guestAnchorRef = useRef<HTMLButtonElement>(null);
  const guestPanelRef = useRef<HTMLDivElement>(null);

  const today = useMemo(() => todayDate(), []);
  const isMobile = useIsMobile();
  const minViewYear = today.getFullYear();
  const minViewMonth = today.getMonth();
  const [viewYear, setViewYear] = useState(minViewYear);
  const [viewMonth, setViewMonth] = useState(minViewMonth);
  const weekdayLabels = useMemo(
    () => weekdayLabelsForLocale(locale),
    [locale]
  );

  const phoneDisplay = companyPhone
    ? formatCompanyPhoneDisplay(companyPhone)
    : "";
  const phoneHref = companyPhone
    ? normalizeStoredTurkishPhone(companyPhone)
    : "";

  useEffect(() => {
    if (!datesOpen && !guestsOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        rootRef.current?.contains(target) ||
        datePanelRef.current?.contains(target) ||
        guestPanelRef.current?.contains(target)
      ) {
        return;
      }
      setDatesOpen(false);
      setGuestsOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [datesOpen, guestsOpen, setDatesOpen, setGuestsOpen]);

  function shiftMonth(offset: number) {
    const date = new Date(viewYear, viewMonth + offset, 1);
    const nextYear = date.getFullYear();
    const nextMonth = date.getMonth();
    if (
      offset < 0 &&
      (nextYear < minViewYear ||
        (nextYear === minViewYear && nextMonth < minViewMonth))
    ) {
      return;
    }
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  }

  function renderMonth(
    year: number,
    month: number,
    options?: { hideOutsideDays?: boolean; fullWidth?: boolean }
  ) {
    const hideOutsideDays = options?.hideOutsideDays ?? false;
    const fullWidth = options?.fullWidth ?? false;
    const cells = buildMonthGrid(year, month);
    return (
      <div className={fullWidth ? "w-full min-w-0 shrink" : "w-[248px] shrink-0"}>
        <p className="mb-2 text-center text-sm font-semibold text-slate-800">
          {monthLabelForLocale(year, month, locale)}
        </p>
        <div className="grid grid-cols-7 gap-0.5">
          {weekdayLabels.map((label) => (
            <div
              key={label}
              className="py-1 text-center text-[10px] font-medium text-slate-600"
            >
              {label}
            </div>
          ))}
          {cells.map((cell, index) => {
            if (hideOutsideDays && !cell.inCurrentMonth) {
              return (
                <div
                  key={`${year}-${month}-pad-${index}`}
                  className="aspect-square min-h-0 sm:aspect-auto sm:min-h-[38px]"
                  aria-hidden
                />
              );
            }

            const dateKey = toDateKey(cell.date);
            const isPast = compareDates(cell.date, today) < 0;
            const current = occupancyMap.get(dateKey) ?? "EMPTY";
            const kind = resolveVillaDayVisualFromMap(
              dateKey,
              occupancyMap,
              checkInDateKeys
            );
            const visual = getPublicVillaDayVisualStyle(kind);

            const inRange =
              previewStart &&
              previewEnd &&
              isDateKeyInRange(dateKey, previewStart, previewEnd);
            const isStart = dateKey === previewStart;
            const isEnd =
              dateKey === previewEnd && previewStart !== previewEnd;

            const canClick = canSelectStayDay({
              dateKey,
              today,
              pendingStart,
              occupancyMap,
              allowOption: true,
              checkInDateKeys,
            });

            const showOccupancyBg =
              !isPast && (current !== "EMPTY" || kind !== "empty");

            const showNightHint =
              Boolean(pendingStart) &&
              hoverDate === dateKey &&
              previewStart &&
              previewEnd &&
              previewStart !== previewEnd &&
              previewNights > 0 &&
              !previewRangeBlocked &&
              (dateKey === previewStart || dateKey === previewEnd);

            return (
              <button
                key={`${year}-${month}-${index}`}
                type="button"
                disabled={!canClick}
                title={holidayDayTitle(dateKey, locale)}
                onMouseEnter={() => {
                  if (pendingStart) setHoverDate(dateKey);
                }}
                onMouseLeave={() => {
                  if (pendingStart) setHoverDate(pendingStart);
                }}
                onClick={() => selectDay(dateKey)}
                className={`relative flex aspect-square min-h-0 items-start justify-start overflow-visible rounded-md border p-0.5 text-left transition sm:aspect-auto sm:min-h-[38px] ${
                  !cell.inCurrentMonth && !hideOutsideDays ? "opacity-45" : ""
                } ${
                  isPast
                    ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300"
                    : canClick
                      ? "cursor-pointer border-slate-100/80 hover:brightness-[0.98]"
                      : "cursor-not-allowed border-slate-100/80 opacity-80"
                } ${
                  isStart || isEnd
                    ? "z-[1] ring-2 ring-sky-500 ring-offset-0"
                    : inRange && !previewRangeBlocked
                      ? "ring-1 ring-sky-300"
                      : ""
                } ${
                  inRange && previewRangeBlocked && !isStart
                    ? "ring-1 ring-red-300"
                    : ""
                }`}
                style={{
                  background: isPast
                    ? "#f8fafc"
                    : showOccupancyBg
                      ? visual.background
                      : "#ffffff",
                }}
              >
                <span
                  className={`text-[11px] font-semibold leading-none ${
                    isPast ? "text-slate-300" : "text-slate-800"
                  }`}
                >
                  {cell.date.getDate()}
                </span>
                <HolidayMarker
                  dateKey={dateKey}
                  tone={isStart || isEnd ? "onDark" : "default"}
                />
                {showNightHint ? (
                  <span className="pointer-events-none absolute -bottom-5 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md">
                    {previewNights}{" "}
                    {previewNights === 1 ? tCommon("night") : tCommon("nights")}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const rightMonth = viewMonth === 11 ? 0 : viewMonth + 1;
  const rightYear = viewMonth === 11 ? viewYear + 1 : viewYear;
  const canGoPrevious =
    viewYear > minViewYear ||
    (viewYear === minViewYear && viewMonth > minViewMonth);

  const canOpenModal = Boolean(checkIn && checkOut && quote?.valid);

  async function handleShare() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const text = buildVillaReservationShareText({
      brandName,
      villaName: villaSummary.name,
      slug: villaSummary.slug,
      origin,
      checkIn,
      checkOut,
      adults: guests.adults,
      children: guests.children,
      pets: allowPets ? guests.pets : 0,
      baseCapacity,
      quote,
      fees: periodFees,
      selections: feeSelections,
      heatedPools,
      poolHeatingSelections,
    });

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: `${brandName} - ${villaSummary.name}`,
          text,
        });
        return;
      }
      await navigator.clipboard.writeText(text);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      /* kullanıcı paylaşımı iptal etti */
    }
  }

  async function handleOpenModal() {
    if (!canOpenModal) return;
    setDatesOpen(false);
    setGuestsOpen(false);
    if (quote?.valid) {
      const benefits = await getMemberBookingBenefitsAction(
        quote.accommodationTotal
      );
      setMemberBenefits(benefits);
    } else {
      setMemberBenefits(null);
    }
    setModalOpen(true);
  }

  const resumeRequestRef = useRef(false);
  useEffect(() => {
    if (!resumeBookingRequest || resumeRequestRef.current) return;
    if (!canOpenModal || !quote?.valid) return;
    resumeRequestRef.current = true;

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.has(VILLA_STAY_RESUME_REQUEST_PARAM)) {
        params.delete(VILLA_STAY_RESUME_REQUEST_PARAM);
        const next = `${window.location.pathname}${
          params.toString() ? `?${params.toString()}` : ""
        }${window.location.hash}`;
        window.history.replaceState(null, "", next);
      }
      requestAnimationFrame(() => {
        document
          .getElementById("rezervasyon-yap")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }

    void handleOpenModal();
  }, [resumeBookingRequest, canOpenModal, quote?.valid]);

  function handleModalSubmit(payload: PreReservationSubmitPayload) {
    if (!checkIn || !checkOut || !quote?.valid) return;

    const formData = new FormData();
    formData.set("villaId", villaId);
    formData.set("checkIn", checkIn);
    formData.set("checkOut", checkOut);
    formData.set("adults", String(guests.adults));
    formData.set("children", String(guests.children));
    formData.set("babies", String(guests.babies));
    formData.set("pets", String(allowPets ? guests.pets : 0));
    formData.set("guestName", payload.guestName);
    formData.set("guestEmail", payload.guestEmail);
    formData.set("guestPhone", payload.guestPhone);
    formData.set("paymentMethod", payload.paymentMethod);
    formData.set("paymentAmount", payload.paymentAmount);
    formData.set("acceptMarketing", payload.acceptMarketing ? "true" : "false");
    if (payload.couponCode) formData.set("couponCode", payload.couponCode);
    if (payload.couponDiscountAmount) {
      formData.set("couponDiscountAmount", String(payload.couponDiscountAmount));
    }
    if (payload.loyaltyVoucherId) {
      formData.set("loyaltyVoucherId", payload.loyaltyVoucherId);
    }
    if (payload.couponBalanceAmount) {
      formData.set("couponBalanceAmount", String(payload.couponBalanceAmount));
    }
    if (payload.agencyDiscountRate) {
      formData.set("agencyDiscountRate", String(payload.agencyDiscountRate));
    }
    if (guestOfferToken) {
      formData.set("offerToken", guestOfferToken);
    }
    if (bookingAccessToken) {
      formData.set("bookingAccessToken", bookingAccessToken);
    }
    formData.set("feeSelections", JSON.stringify(feeSelections));
    formData.set(
      "poolHeatingSelections",
      JSON.stringify(poolHeatingSelections)
    );
    startTransition(() => {
      formAction(formData);
    });
  }

  return (
    <div
      id="rezervasyon-yap"
      ref={rootRef}
      className="sticky top-[var(--villa-detail-sticky-below-nav,9rem)] overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-100 to-slate-50 shadow-[0_12px_40px_rgba(15,23,42,0.1)]"
    >
      <div className="border-b border-slate-200/70 bg-white/80 px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-bold tracking-tight text-slate-900">
              {t("makeReservation")}
            </h3>
            {!checkIn || !checkOut ? (
              pricePerNight ? (
                <p className="mt-0.5 text-xs text-slate-500">
                  {t("selectDatesHint")}
                </p>
              ) : (
                <p className="mt-0.5 text-xs font-semibold text-amber-700">
                  {t("selectDates")}
                </p>
              )
            ) : quote?.valid ? (
              <p className="mt-1 text-[15px] font-bold leading-tight text-slate-900">
                {t("nightsTotal", { nights: quote.nights })}
                <span className="mx-1.5 font-semibold text-slate-400">·</span>
                {shownDiscount > 0 ? (
                  <>
                    {t("total")}{" "}
                    <span className="text-emerald-600">
                      {(displayTotals?.grandTotal ?? quote.total).toLocaleString(
                        localeToBcp47(locale)
                      )}{" "}
                      {quote.currency}
                    </span>
                    <IndicativeForeignTotal
                      amount={displayTotals?.grandTotal ?? quote.total}
                      fromCurrency={quote.currency}
                      locale={locale}
                      exchangeRates={exchangeRates}
                    />
                    <span className="mt-0.5 block text-[11px] font-semibold text-teal-700">
                      {t("discountApplied", { label: shownDiscountLabel })}
                    </span>
                  </>
                ) : (
                  <>
                    {t("total")}{" "}
                    <span className="text-emerald-600">
                      {(displayTotals?.grandTotal ?? quote.total).toLocaleString(
                        localeToBcp47(locale)
                      )}{" "}
                      {quote.currency}
                    </span>
                    <IndicativeForeignTotal
                      amount={displayTotals?.grandTotal ?? quote.total}
                      fromCurrency={quote.currency}
                      locale={locale}
                      exchangeRates={exchangeRates}
                    />
                  </>
                )}
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-amber-700">
                {quote?.invalidReason ?? t("selectDatesToCalculate")}
              </p>
            )}
            {quote?.valid ? (
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                Konaklama{" "}
                {quote.accommodationTotal.toLocaleString(localeToBcp47(locale))}{" "}
                {quote.currency}
                {quote.cleaningFee > 0
                  ? ` · Temizlik ${quote.cleaningFee.toLocaleString(localeToBcp47(locale))} ${quote.currency}`
                  : ""}
                {shownDiscount > 0
                  ? ` · ${shownDiscountLabel} −${shownDiscount.toLocaleString(localeToBcp47(locale))} ${quote.currency}`
                  : ""}
              </p>
            ) : null}
            {quote?.valid && memberBenefits && !memberBenefits.loggedIn && offerDiscountAmount <= 0 ? (
              <p className="mt-1 text-[11px] font-medium text-amber-800">
                {t("memberLoginDiscount")}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              void handleShare();
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            aria-label={t("share")}
          >
            {shareCopied ? (
              <Check className="h-3.5 w-3.5 text-teal-600" />
            ) : (
              <Share2 className="h-3.5 w-3.5 text-slate-600" />
            )}
            {shareCopied ? t("copied") : t("share")}
          </button>
        </div>
      </div>

      <div className="space-y-1.5 p-2.5 sm:p-3">
        {state.error && !modalOpen ? (
          <div className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-700">
            {state.error}
          </div>
        ) : null}

        {minStayInfoVisible && quote?.belowMinStay && quote.minStayNights ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-sm text-sky-800">
            {t("minStayInfo", { nights: quote.minStayNights })}
          </div>
        ) : null}

        <div>
          <button
            ref={dateAnchorRef}
            type="button"
            onClick={() => {
              if (datesOpen) {
                setDatesOpen(false);
                return;
              }
              openDatePicker();
              if (checkIn) {
                const date = parseDateKey(checkIn);
                setViewYear(date.getFullYear());
                setViewMonth(date.getMonth());
              }
            }}
            className="grid w-full grid-cols-2 overflow-hidden rounded-lg border border-slate-200 bg-white text-left shadow-sm transition hover:border-emerald-300"
          >
            <div className="flex items-center gap-1.5 border-r border-slate-100 px-2.5 py-2">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {t("checkInDate")}
                </p>
                <p
                  className={`text-[12px] font-semibold leading-snug ${
                    checkIn ? "text-slate-900" : "text-slate-600"
                  }`}
                >
                  {checkIn
                    ? formatBookingDate(checkIn, locale)
                    : t("selectDate")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-2">
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {t("checkOutDate")}
                </p>
                <p
                  className={`text-[12px] font-semibold leading-snug ${
                    checkOut ? "text-slate-900" : "text-slate-600"
                  }`}
                >
                  {checkOut
                    ? formatBookingDate(checkOut, locale)
                    : t("selectDate")}
                </p>
              </div>
            </div>
          </button>

          <FloatingPanel
            open={datesOpen}
            anchorRef={dateAnchorRef}
            panelRef={datePanelRef}
            align="center"
            fitContent
            className="w-[min(100vw-2rem,32rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl sm:w-auto"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                disabled={!canGoPrevious}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="flex w-full flex-col gap-4 sm:flex-row sm:gap-4">
              {renderMonth(viewYear, viewMonth, {
                hideOutsideDays: isMobile,
                fullWidth: isMobile,
              })}
              {!isMobile ? renderMonth(rightYear, rightMonth) : null}
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-500">
              <HolidayCalendarLegend label={tHome("officialHoliday")} />
            </p>
          </FloatingPanel>
        </div>

        <div>
          <button
            ref={guestAnchorRef}
            type="button"
            onClick={() => {
              setGuestsOpen(!guestsOpen);
              setDatesOpen(false);
            }}
            className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left shadow-sm transition hover:border-emerald-300"
          >
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                {t("guest")}
              </p>
              <p className="truncate text-[12px] font-semibold text-slate-900">
                {guestSummary(guests, allowPets, {
                  adults: t("adults"),
                  children: t("children"),
                  babies: t("babies"),
                  pets: t("pets"),
                })}
              </p>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-400 transition ${
                guestsOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          <FloatingPanel
            open={guestsOpen}
            anchorRef={guestAnchorRef}
            panelRef={guestPanelRef}
            className="rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
          >
            <GuestPicker
              counts={guests}
              onChange={setGuests}
              showPets={allowPets}
              maxGuests={maxGuests}
              baseCapacity={baseCapacity}
              extraCapacity={extraCapacity}
              ownerChildApprovalNotice={t("childOwnerApprovalNotice")}
              confirmLabel={t("done")}
              onConfirm={() => setGuestsOpen(false)}
            />
          </FloatingPanel>
          {ownerApprovedChildGuestNoticeVisible(
            baseCapacity,
            extraCapacity,
            guests.adults,
            guests.children
          ) ? (
            <p className="mt-1.5 rounded-lg border border-amber-100 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-900">
              {t("childOwnerApprovalNotice")}
            </p>
          ) : null}
        </div>

        <ReservationPriceSummary
          quote={quote}
          fees={periodFees}
          pets={allowPets ? guests.pets : 0}
          adults={guests.adults}
          childGuests={guests.children}
          baseCapacity={baseCapacity}
          checkIn={checkIn}
          checkOut={checkOut}
          heatedPools={heatedPoolsInTl}
          selections={feeSelections}
          poolHeatingSelections={poolHeatingSelections}
          memberDiscountAmount={shownDiscount}
          memberDiscountLabel={shownDiscountLabel}
          displayTotals={displayTotals ?? undefined}
          onSelectionChange={(key, value) =>
            setFeeSelections((prev) => ({ ...prev, [key]: value }))
          }
          onPoolHeatingChange={(poolId, value) =>
            setPoolHeatingSelections((prev) => ({ ...prev, [poolId]: value }))
          }
        />

        <button
          type="button"
          onClick={handleOpenModal}
          disabled={pending || !canOpenModal || guestsOpen}
          className={`w-full rounded-lg py-2.5 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed ${
            guestsOpen || !canOpenModal || pending
              ? "bg-emerald-600/40 hover:bg-emerald-600/40"
              : "bg-emerald-600 hover:bg-emerald-700"
          }`}
        >
          {t("preReservation")}
        </button>
      </div>

      {phoneDisplay && phoneHref ? (
        <div className="border-t border-slate-200/80 px-2.5 pb-2.5 pt-0">
          <a
            href={`tel:${phoneHref}`}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-2 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
          >
            <Phone className="h-4 w-4 text-emerald-600" />
            {phoneDisplay}
          </a>
        </div>
      ) : null}

      {quote?.valid ? (
        <PreReservationModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onSubmit={handleModalSubmit}
          pending={pending}
          error={modalOpen ? state.error : null}
          villa={villaSummary}
          guests={guests}
          checkIn={checkIn}
          checkOut={checkOut}
          quote={{
            ...quote,
            total: pricingTotals?.grandTotal ?? quote.total,
            prepaymentAmount:
              pricingTotals?.prepaymentAmount ?? quote.prepaymentAmount,
            checkInPayment:
              pricingTotals?.checkInPayment ?? quote.checkInPayment,
          }}
          brandName={brandName}
          memberBenefits={memberBenefits}
          offerGuest={offerGuest}
          offerDiscount={
            offerDiscountAmount > 0 && offerDiscountAmount >= memberDiscountAmount
              ? {
                  amount: offerDiscountAmount,
                  label: guestOffer?.label || shownDiscountLabel,
                  agencyDiscountRate: guestOffer?.rate ?? 0,
                }
              : null
          }
          allowPrepaymentOption={allowPrepaymentOption}
          allowFullPaymentOption={allowFullPaymentOption}
        />
      ) : null}
    </div>
  );
}

function IndicativeForeignTotal({
  amount,
  fromCurrency,
  locale,
  exchangeRates,
}: {
  amount: number;
  fromCurrency: string;
  locale: string;
  exchangeRates: PublicExchangeRates;
}) {
  const display = preferredDisplayCurrency(locale);
  if (display === "TL" || display === fromCurrency) return null;
  const converted = convertCurrencyAmount(
    amount,
    fromCurrency,
    display,
    exchangeRates
  );
  if (!converted) return null;
  const symbol = currencySymbol(display);
  return (
    <span className="mt-0.5 block text-[11px] font-medium text-slate-500">
      ≈ {symbol}
      {converted.toLocaleString(localeToBcp47(locale), {
        maximumFractionDigits: 0,
      })}
    </span>
  );
}
