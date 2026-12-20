import { CONFIG } from "@/engine/config";
import { ClinicRules } from "@/components/app/ClinicRules";

/** Reads the engine's real thresholds on the server and hands the plain numbers to the page. */
export default function Page() {
  return (
    <ClinicRules
      config={{
        missingResultDays: CONFIG.missingResultDays,
        imagingResultDays: CONFIG.imagingResultDays,
        referralResultDays: CONFIG.referralResultDays,
        inClinicDrawResultDays: CONFIG.inClinicDrawResultDays,
        spokenOrderGraceDays: CONFIG.spokenOrderGraceDays,
        singleDateGraceDays: CONFIG.singleDateGraceDays,
        dueSoonDays: CONFIG.dueSoonDays,
        escalationAckDays: CONFIG.escalationAckDays,
        escalationCooldownDays: CONFIG.escalationCooldownDays,
        agendaItemWindowDays: CONFIG.agendaItemWindowDays,
        transferStaleDays: CONFIG.transferStaleDays,
        matchAcceptThreshold: CONFIG.matchAcceptThreshold,
        matchProposeThreshold: CONFIG.matchProposeThreshold,
        citationFuzzyThreshold: CONFIG.citationFuzzyThreshold,
        quiet: CONFIG.quietUpdatePolicy,
      }}
    />
  );
}
