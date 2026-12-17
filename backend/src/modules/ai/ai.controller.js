import { listProducts } from '../products/products.service.js';
import { parseCommand } from './aiParser.service.js';
import { buildExecutionPreview } from './intentRouter.service.js';
import { transcribeAudio } from './transcription.service.js';

export async function postTranscribe(req, res) {
  const result = await transcribeAudio({
    file: req.file,
    durationSeconds: req.body?.durationSeconds,
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
}

export async function postParse(req, res) {
  const { transcript, mode } = req.validated.body;
  const { products: catalogue } = await listProducts();

  const { parsedCommand, meta } = await parseCommand({
    transcript,
    catalogue,
    mode,
  });

  return res.status(200).json({
    success: true,
    data: parsedCommand,
    meta,
  });
}

export async function postExecutePreview(req, res) {
  const { transcript, parsedCommand: providedCommand, mode } = req.validated.body;

  let parsedCommand = providedCommand;
  let meta = { parserMode: 'user_edited', model: null };

  if (!parsedCommand) {
    const { products: catalogue } = await listProducts();
    const parseResult = await parseCommand({
      transcript,
      catalogue,
      mode,
    });
    parsedCommand = parseResult.parsedCommand;
    meta = parseResult.meta;
  }

  const preview = await buildExecutionPreview(parsedCommand);

  return res.status(200).json({
    success: true,
    data: {
      parsedCommand,
      preview,
    },
    meta,
  });
}
