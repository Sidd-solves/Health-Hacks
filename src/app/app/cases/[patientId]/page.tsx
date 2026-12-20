import { Suspense } from "react";
import { CaseWorkspace } from "@/components/app/case/CaseWorkspace";

export default function CasePage() {
  return (
    <Suspense>
      <CaseWorkspace />
    </Suspense>
  );
}
