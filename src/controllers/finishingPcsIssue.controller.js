import { createFinishingPcsIssueService, deleteFinishingPcsIssueService, getFinishingPcsIssuesService } from "../services/finishingPcsIssue.service.js";

export async function getFinishingPcsIssues(req, res, next) {
  try { res.status(200).json({ success: true, data: await getFinishingPcsIssuesService(req.user?.id || req.user?.userId) }); }
  catch (error) { next(error); }
}

export async function createFinishingPcsIssue(req, res, next) {
  try { res.status(201).json({ success: true, data: await createFinishingPcsIssueService(req.user?.id || req.user?.userId, req.body || {}) }); }
  catch (error) { next(error); }
}

export async function deleteFinishingPcsIssue(req, res, next) {
  try { res.status(200).json({ success: true, data: await deleteFinishingPcsIssueService(req.user?.id || req.user?.userId, req.params.id) }); }
  catch (error) { next(error); }
}
