import prisma from "../src/config/prisma.js";
import { createFinishingPcsIssueRepo, getFinishingPcsIssuesRepo } from "../src/repositories/finishingPcsIssue.repository.js";

const userId = process.argv[2];
if (!userId) {
  console.error("Usage: npm run seed:finishing-pcs-demo -- <userId>");
  process.exitCode = 1;
} else {
  try {
    const { issues } = await getFinishingPcsIssuesRepo(userId);
    const marker = "[TEST DATA] Finishing Pcs Issue demo";
    const existing = issues.find((issue) => issue.remarks === marker);
    const record = existing || await createFinishingPcsIssueRepo(userId, {
      issueDate: new Date().toISOString(),
      previousProcess: "Pre Finishing (Demo)",
      processName: "Finishing Inspection (Demo)",
      worksiteType: "In House",
      sourceType: "Demo Seed",
      lotNo: "TEST-FIN-001",
      productSku: "DEMO-PCS-001",
      partyName: "TEST PARTY (Demo)",
      sizeDetails: [{ size: "M", pendingQty: 12 }, { size: "L", pendingQty: 8 }],
      pcsDetails: [
        { size: "M", pastQty: 0, reqQty: 12, issueQty: 10, remark: "Sample size row" },
        { size: "L", pastQty: 0, reqQty: 8, issueQty: 8, remark: "Sample size row" },
      ],
      materials: [{ sku: "DEMO-THREAD-001", width: "—", gsm: "—", avgConsumption: 0.2, requiredQty: 3.6 }],
      qty: 18,
      preparedBy: "Demo User",
      remarks: marker,
      status: "Open",
    });
    console.log(`${existing ? "Existing" : "Created"} demo record: ${record.fpiNo} (${record.id})`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
