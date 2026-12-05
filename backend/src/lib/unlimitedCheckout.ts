import { z } from "zod";

export const unlimitedPaxCountSchema = z.coerce.number().int().positive().max(100);

export const unlimitedRoundGuestCountSchema = z.object({
  additionalGuests: z.coerce.number().int().min(0).max(100)
});

export type UnlimitedPackageLine = {
  session_id: string;
  round_number: number | null;
  name: string;
  covers: number;
  price_per_cover: number;
  total: number;
};

export function buildUnlimitedPackageLines(input: {
  sessionId: string;
  paxCount: number;
  pricePerPerson: number;
  rounds: Array<{ round_number: number; pax_count: number | null }>;
}): UnlimitedPackageLine[] {
  const roundLines = input.rounds
    .filter((round) => round.pax_count !== null && round.pax_count > 0)
    .map((round) => ({
      session_id: input.sessionId,
      round_number: round.round_number,
      name: `Unlimited round ${round.round_number}`,
      covers: round.pax_count!,
      price_per_cover: input.pricePerPerson,
      total: money(round.pax_count! * input.pricePerPerson)
    }));

  if (roundLines.length === 0) {
    const legacyCovers = Math.max(input.paxCount, 0);
    return legacyCovers > 0
      ? [{
          session_id: input.sessionId,
          round_number: null,
          name: "Unlimited package",
          covers: legacyCovers,
          price_per_cover: input.pricePerPerson,
          total: money(legacyCovers * input.pricePerPerson)
        }]
      : [];
  }

  const legacyCovers = Math.max(
    input.paxCount - roundLines.reduce((total, line) => total + line.covers, 0),
    0
  );
  return legacyCovers > 0
    ? [{
        session_id: input.sessionId,
        round_number: null,
        name: "Unlimited package",
        covers: legacyCovers,
        price_per_cover: input.pricePerPerson,
        total: money(legacyCovers * input.pricePerPerson)
      }, ...roundLines]
    : roundLines;
}

export function keepPositiveQuantityLines<T extends { quantity: number }>(lines: T[]): T[] {
  return lines.filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);
}

function money(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
