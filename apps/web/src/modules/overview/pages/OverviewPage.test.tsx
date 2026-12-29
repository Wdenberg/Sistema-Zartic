// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, stubModuleApi } from '../../../test/api-stub.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { Overview } from '../api.ts';
import { overviewCards } from './OverviewPage.tsx';

/**
 * Visão geral (F04, RF-71): só os agregados de `GET /api/overview`, sem baixar clientes nem atendimentos; cada
 * indicador leva à área dele quando o usuário a vê; carga e erro com nova tentativa.
 */

let stopListening: () => void;
beforeEach(() => {
  setBrowserPath('/login');
  stopListening = onSessionEnded(vi.fn());
});
afterEach(() => {
  cleanup();
  stopListening();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

const OVERVIEW: Overview = {
  generatedAt: '2026-12-21T15:00:00.000Z',
  customers: { active: 12 },
  operations: { period: '2026-12', tasks: 40, tickets: 7 },
  sync: { failed: 2 },
  processes: { late: 3 },
};

const stat = (label: string) => within(document.querySelector('.overview-stats') as HTMLElement).getByText(label).closest('.stat') as HTMLElement;

describe('visão geral', () => {
  it('indicadores da API, com links só para as áreas liberadas; nenhuma outra chamada', async () => {
    const sent = stubModuleApi(['customers:view', 'home:view', 'processes:view', 'reports:view'], (request, url) =>
      url.pathname === '/api/overview' ? json(200, OVERVIEW) : undefined,
    );
    renderAt('/', <AppRoutes />);

    expect(await screen.findByText('Clientes ativos')).toBeTruthy();
    expect(stat('Clientes ativos').querySelector('strong')?.textContent).toBe('12');
    expect(stat('Tarefas (OS)').textContent).toContain('Sincronizadas em dezembro de 2026');
    expect(stat('Chamados').querySelector('strong')?.textContent).toBe('07');
    expect(stat('Sincronizações com falha').className).toBe('stat red');
    expect(stat('Processos atrasados').querySelector('strong')?.textContent).toBe('03');

    expect(stat('Clientes ativos').tagName).toBe('A');
    expect(stat('Clientes ativos').getAttribute('href')).toBe('/customers');
    expect(stat('Processos atrasados').getAttribute('href')).toBe('/processes');
    // Sem records:view nem integrations:view: o número aparece, mas sem link.
    expect(stat('Chamados').tagName).toBe('DIV');
    expect(stat('Sincronizações com falha').tagName).toBe('DIV');
    expect(screen.getByRole('link', { name: /Relatório mensal/ }).getAttribute('href')).toBe('/reports');
    expect(screen.queryByRole('link', { name: /Preparar integração/ })).toBeNull();
    expect(screen.getByText(/Números calculados em/)).toBeTruthy();
    expect(callsOf(sent)).toEqual(['GET /api/overview']);
  });

  it('sem processes:view a API manda null e o indicador some', () => {
    const labels = overviewCards({ ...OVERVIEW, processes: null, sync: { failed: 0 } }).map((c) => [c.label, c.tone]);
    expect(labels).toEqual([
      ['Clientes ativos', ''],
      ['Tarefas (OS)', ''],
      ['Chamados', 'yellow'],
      ['Sincronizações com falha', 'green'],
    ]);
  });

  it('carga, erro e nova tentativa; "Atualizar" relê', async () => {
    let fail = true;
    const sent = stubModuleApi(['home:view'], (request, url) =>
      url.pathname === '/api/overview' ? (fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.') : json(200, OVERVIEW)) : undefined,
    );
    renderAt('/', <AppRoutes />);
    expect(await screen.findByText('Carregando os indicadores…')).toBeTruthy();
    expect(await screen.findByText('Erro interno. Tente novamente.', {}, { timeout: 3000 })).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Clientes ativos')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    await waitFor(() => expect(callsOf(sent).filter((c) => c === 'GET /api/overview').length).toBeGreaterThanOrEqual(3));

    // "Atualizar" que falha com os números na tela: o aviso aparece e os números ficam.
    await waitFor(() => expect((screen.getByRole('button', { name: /Atualizar/ }) as HTMLButtonElement).disabled).toBe(false));
    fail = true;
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect(await screen.findByText('Erro interno. Tente novamente.', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('Clientes ativos')).toBeTruthy();
  });
});
