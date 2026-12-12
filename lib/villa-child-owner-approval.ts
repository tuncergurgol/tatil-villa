/** Kişi kapasitesi 2 ve ek kapasite 0 — en fazla 1 çocuk, villa sahibi onayıyla. */
export function allowsOwnerApprovedChildGuest(
  baseCapacity: number,
  extraCapacity: number
) {
  return baseCapacity === 2 && extraCapacity === 0;
}

export function ownerApprovedChildGuestNoticeVisible(
  baseCapacity: number,
  extraCapacity: number,
  adults: number,
  children: number
) {
  return (
    allowsOwnerApprovedChildGuest(baseCapacity, extraCapacity) && children > 0
  );
}

/** Yetişkin + çocuk üst sınırı (bebek hariç). */
export function guestPickerAdultsChildrenLimits(
  baseCapacity: number,
  extraCapacity: number,
  counts: { adults: number; children: number }
) {
  const hard = baseCapacity + extraCapacity;
  if (!allowsOwnerApprovedChildGuest(baseCapacity, extraCapacity)) {
    return {
      adultMax: Math.max(1, hard - counts.children),
      childMax: Math.max(0, hard - counts.adults),
    };
  }
  const soft = hard + 1;
  const childMax = Math.min(1, Math.max(0, soft - counts.adults));
  const adultMax =
    counts.children > 0
      ? Math.max(1, Math.min(baseCapacity, soft - counts.children))
      : Math.max(1, hard);
  return { adultMax, childMax };
}

export function validateAdultsChildrenCapacity(
  baseCapacity: number,
  extraCapacity: number,
  adults: number,
  children: number
): { ok: true } | { ok: false; message: string } {
  const hard = baseCapacity + extraCapacity;
  const total = adults + children;
  if (total <= hard) return { ok: true };
  if (
    allowsOwnerApprovedChildGuest(baseCapacity, extraCapacity) &&
    children >= 1 &&
    children <= 1 &&
    total <= hard + 1 &&
    adults >= 1 &&
    adults <= baseCapacity
  ) {
    return { ok: true };
  }
  return {
    ok: false,
    message: `Bu villa en fazla ${hard} kişi alabilir.`,
  };
}