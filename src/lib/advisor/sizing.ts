/**
 * Pure GBP position-sizing calculator aligned with Section 10 of
 * Intelligent Investing & Trading:
 *   - Normal tactical risk: 0.5% to 1.0% of portfolio value
 *   - Exceptional maximum: 2.0% (requires explicit approval)
 *   - Combined tactical risk cap: 5.0%
 *   - No leverage or borrowing (cash-capped to account value & available cash)
 */

export interface AdvisorSizingInput {
  accountValueGbp: number;
  riskPercent: number;
  stopDistancePercent: number;
  availableCashGbp?: number;
  targetGainPercent?: number;
  existingTacticalRiskGbp?: number;
  isNonGbpInstrument?: boolean;
}

export interface AdvisorSizingResult {
  plannedRiskGbp: number;
  uncappedPositionSizeGbp: number;
  positionSizeGbp: number;
  cashCapped: boolean;
  portfolioExposurePct: number;
  rewardToRiskRatio: number | null;
  estimatedRoundTripFxCostGbp: number;
  combinedTacticalRiskPct: number;
  warnings: string[];
}

export const T212_FX_FEE_PER_SIDE = 0.0015;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateAdvisorPositionSize(input: AdvisorSizingInput): AdvisorSizingResult {
  const {
    accountValueGbp,
    riskPercent,
    stopDistancePercent,
    availableCashGbp,
    targetGainPercent,
    existingTacticalRiskGbp = 0,
    isNonGbpInstrument = false,
  } = input;

  if (!Number.isFinite(accountValueGbp) || accountValueGbp <= 0) {
    throw new Error('Account value must be greater than £0');
  }
  if (!Number.isFinite(riskPercent) || riskPercent <= 0) {
    throw new Error('Risk percentage must be greater than 0%');
  }
  if (!Number.isFinite(stopDistancePercent) || stopDistancePercent <= 0 || stopDistancePercent >= 100) {
    throw new Error('Stop distance must be between 0% and 100%');
  }

  const plannedRiskGbp = round2(accountValueGbp * (riskPercent / 100));
  const uncappedPositionSizeGbp = round2(plannedRiskGbp / (stopDistancePercent / 100));
  const cashCeiling = availableCashGbp != null && Number.isFinite(availableCashGbp)
    ? Math.max(0, Math.min(accountValueGbp, availableCashGbp))
    : accountValueGbp;
  const positionSizeGbp = round2(Math.min(uncappedPositionSizeGbp, cashCeiling));
  const cashCapped = uncappedPositionSizeGbp > cashCeiling + 0.005;
  const portfolioExposurePct = round2((positionSizeGbp / accountValueGbp) * 100);

  const rewardToRiskRatio =
    targetGainPercent != null && Number.isFinite(targetGainPercent) && targetGainPercent > 0
      ? round2(targetGainPercent / stopDistancePercent)
      : null;

  const estimatedRoundTripFxCostGbp = isNonGbpInstrument
    ? round2(positionSizeGbp * T212_FX_FEE_PER_SIDE * 2)
    : 0;

  const combinedTacticalRiskPct = round2(
    ((Math.max(0, existingTacticalRiskGbp) + plannedRiskGbp) / accountValueGbp) * 100
  );

  const warnings: string[] = [];
  if (riskPercent > 2.0) {
    warnings.push('Risk exceeds the 2.0% hard tactical ceiling. Reduce risk to 0.5%–1.0%.');
  } else if (riskPercent > 1.0) {
    warnings.push('Risk is above the 0.5%–1.0% normal tactical range (requires explicit approval up to 2.0%).');
  }
  if (combinedTacticalRiskPct > 5.0) {
    warnings.push(
      `Combined tactical risk (${combinedTacticalRiskPct.toFixed(1)}%) exceeds the 5.0% portfolio cap.`
    );
  }
  if (rewardToRiskRatio !== null && rewardToRiskRatio < 2.0) {
    warnings.push(
      `Reward-to-risk (${rewardToRiskRatio.toFixed(2)}:1) is below the preferred 2:1 tactical threshold.`
    );
  }
  if (cashCapped) {
    warnings.push('Position size was capped to available unleveraged GBP cash (no margin/borrowing).');
  }
  if (isNonGbpInstrument && estimatedRoundTripFxCostGbp > 0 && plannedRiskGbp > 0) {
    const fxShareOfRiskPct = (estimatedRoundTripFxCostGbp / plannedRiskGbp) * 100;
    if (fxShareOfRiskPct >= 10) {
      warnings.push(
        `Trading 212 0.30% round-trip FX fee (~£${estimatedRoundTripFxCostGbp.toFixed(2)}) consumes ${fxShareOfRiskPct.toFixed(0)}% of your planned risk.`
      );
    }
  }

  return {
    plannedRiskGbp,
    uncappedPositionSizeGbp,
    positionSizeGbp,
    cashCapped,
    portfolioExposurePct,
    rewardToRiskRatio,
    estimatedRoundTripFxCostGbp,
    combinedTacticalRiskPct,
    warnings,
  };
}
