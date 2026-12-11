import { generateLayouts, type GeneratedLayouts, type GenerateRequest } from './generate.ts';

// Runs the layout generator off the page's thread, so the editor stays usable meanwhile.
export type GenerateReply = { progress: number } | { result: GeneratedLayouts };
const reply = (message: GenerateReply) => postMessage(message);

onmessage = ({ data }: MessageEvent<GenerateRequest>) => reply({ result: generateLayouts(data, progress => reply({ progress })) });
