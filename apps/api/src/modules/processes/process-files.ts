/** RN-46. O que vale para qualquer arquivo enviado (tipos, 10 MB, nome) fica em `shared/files.ts`. */
export const MAX_FILES_PER_STEP = 30;

/** Chave no armazenamento (ADR-010/015): só IDs gerados pelo servidor, nunca o nome do arquivo. */
export const processFileKey = (organizationId: string, runId: string, fileId: string) => `processes/${organizationId}/${runId}/${fileId}`;
