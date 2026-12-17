import {
  FIELDWORK_CSV_SCHEMA,
  importFieldworkCsv,
  importWorkspaceDataCsv,
  listImportBatches,
} from './csvImporter.service.js';
import {
  exportReportsCsv,
  getEvaluationMetrics,
  getReportsSummary,
  replayHistoricalOrders,
} from './reports.service.js';

export async function getSummary(req, res) {
  const filters = req.validated?.query ?? {};
  const summary = await getReportsSummary(filters);
  return res.status(200).json({
    success: true,
    data: summary,
  });
}

export async function getExportCsv(req, res) {
  const filters = req.validated?.query ?? {};
  const csv = await exportReportsCsv(filters);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bolokhata-report.csv"');
  return res.status(200).send(csv);
}

export async function postImportFieldwork(_req, res) {
  const result = await importWorkspaceDataCsv();
  return res.status(result.alreadyImported ? 200 : 201).json({
    success: true,
    data: result,
  });
}

export async function postImportCsv(req, res) {
  const { csvText, sourceName } = req.validated.body;
  const result = await importFieldworkCsv({ csvText, sourceName });
  return res.status(result.alreadyImported ? 200 : 201).json({
    success: true,
    data: result,
  });
}

export async function getImports(_req, res) {
  const batches = await listImportBatches();
  return res.status(200).json({
    success: true,
    data: batches,
    meta: {
      expectedSchema: FIELDWORK_CSV_SCHEMA,
    },
  });
}

export async function getEvaluation(_req, res) {
  const evaluation = await getEvaluationMetrics();
  return res.status(200).json({
    success: true,
    data: evaluation,
  });
}

export async function postReplay(_req, res) {
  const replay = await replayHistoricalOrders();
  return res.status(200).json({
    success: true,
    data: replay,
  });
}
