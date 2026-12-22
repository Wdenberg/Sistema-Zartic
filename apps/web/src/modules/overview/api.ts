import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Visão geral (`docs/spec/artigos-visao-geral.md`, RF-71): só agregados, calculados pela API conforme as permissões de
 * quem pede. A tela não baixa clientes nem atendimentos para contar no navegador.
 */

export type Overview = components['schemas']['Overview'];

export const overviewKeys = { all: ['overview'] as const };

/** `GET /api/overview`: a API guarda os números por até 60 s (`generatedAt` diz quando foram calculados). */
export const overviewQuery = () => queryOptions({ queryKey: overviewKeys.all, queryFn: () => unwrap(api.GET('/api/overview')) });
