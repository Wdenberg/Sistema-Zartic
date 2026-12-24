// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, stubModuleApi } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import { matchesArticle, type Article } from '../api.ts';
import { ARTICLE_NOT_FOUND } from './ArticlesPage.tsx';

/**
 * Artigos 360 (F04, RF-70): a lista da API, a busca na tela (fora da URL), o artigo em `/articles/<id>` com seções
 * em parágrafo e em lista, id desconhecido, vazio, erro e o aviso de área sem permissão.
 */

beforeAll(installDialogPolyfill);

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

const article = (patch: Partial<Article>): Article => ({
  id: 'acesso',
  title: 'O acesso facial não reconheceu. E agora?',
  category: 'Controle de acesso',
  icon: 'access',
  color: 'gold',
  minutes: 3,
  summary: 'Verificações simples para uma entrada mais tranquila.',
  intro: 'Introdução fictícia.',
  sections: [
    { title: 'Antes de chamar', items: ['Passo um fictício.', 'Passo dois fictício.'] },
    { title: 'Quando abrir um chamado', text: 'Parágrafo fictício.' },
  ],
  active: true,
  revision: 1,
  createdAt: '2026-12-24T12:00:00.000Z',
  updatedAt: '2026-12-24T12:00:00.000Z',
  ...patch,
});
const ARTICLES = [article({}), article({ id: 'rede', title: 'Câmeras sem imagem', category: 'CFTV', icon: 'desconhecido', color: null, summary: 'Rede e energia.' })];

function stubArticles(items: Article[] | (() => Response) = ARTICLES, scopes = ['articles:view', 'home:view']) {
  return stubModuleApi(scopes, (request, url) => {
    if (url.pathname !== '/api/articles') return undefined;
    return typeof items === 'function' ? items() : json(200, { items });
  });
}

describe('artigos', () => {
  it('lista da API; a busca filtra na tela, sem acento, e não vai para a URL nem para a API', async () => {
    const sent = stubArticles();
    renderAt('/articles', <AppRoutes />);

    expect(await screen.findByRole('link', { name: /O acesso facial não reconheceu/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Câmeras sem imagem/ }).getAttribute('href')).toBe('/articles/rede');

    fireEvent.change(screen.getByLabelText('Pesquisar artigos'), { target: { value: 'CAMERAS' } });
    expect(screen.queryByRole('link', { name: /O acesso facial/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Câmeras sem imagem/ })).toBeTruthy();
    expect(screen.getByText('1 artigo encontrado.').getAttribute('role')).toBe('status');
    fireEvent.change(screen.getByLabelText('Pesquisar artigos'), { target: { value: 'nada disso' } });
    expect(screen.getByText('Nenhum artigo encontrado.')).toBeTruthy();
    expect(screen.getByText('0 artigos encontrados.').getAttribute('role')).toBe('status');

    expect(screen.getByTestId('location').textContent).toBe('/articles');
    expect(callsOf(sent)).toEqual(['GET /api/articles']);
  });

  it('abre o artigo em /articles/<id>, com lista e parágrafo; fechar volta à lista', async () => {
    stubArticles();
    renderAt('/articles', <AppRoutes />);
    const card = await screen.findByRole('link', { name: /O acesso facial não reconheceu/ });
    card.focus();
    fireEvent.click(card);

    const dialog = await screen.findByRole('dialog', { name: 'O acesso facial não reconheceu. E agora?' });
    expect(screen.getByTestId('location').textContent).toBe('/articles/acesso');
    expect(dialog.textContent).toContain('Controle de acesso · 3 min de leitura');
    expect([...dialog.querySelectorAll('ol li')].map((li) => li.textContent)).toEqual(['Passo um fictício.', 'Passo dois fictício.']);
    expect(dialog.textContent).toContain('Parágrafo fictício.');

    fireEvent.click(screen.getByRole('button', { name: 'Fechar janela' }));
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/articles'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // O foco volta ao cartão que abriu o artigo.
    expect(document.activeElement).toBe(screen.getByRole('link', { name: /O acesso facial não reconheceu/ }));
  });

  it('id desconhecido: aviso, sem janela; a lista continua', async () => {
    stubArticles();
    renderAt('/articles/nao-existe', <AppRoutes />);
    expect(await screen.findByText(new RegExp(ARTICLE_NOT_FOUND))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: /Câmeras sem imagem/ })).toBeTruthy();
  });

  it('vazio e erro com nova tentativa', async () => {
    stubArticles([]);
    renderAt('/articles', <AppRoutes />);
    expect(await screen.findByText('Nenhum artigo publicado.')).toBeTruthy();
    cleanup();

    let fail = true;
    stubArticles(() => (fail ? apiError(500, 'INTERNAL_ERROR', 'Erro interno. Tente novamente.') : json(200, { items: ARTICLES })));
    renderAt('/articles', <AppRoutes />);
    expect(await screen.findByText('Erro interno. Tente novamente.', {}, { timeout: 3000 })).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('link', { name: /Câmeras sem imagem/ })).toBeTruthy();
  });

  it('sem articles:view: "Área sem permissão" e nenhuma chamada a /api/articles', async () => {
    const sent = stubArticles(ARTICLES, ['home:view']);
    renderAt('/articles', <AppRoutes />);
    expect(await screen.findByRole('heading', { name: 'Área sem permissão' })).toBeTruthy();
    expect(callsOf(sent)).toEqual([]);
  });

  it('a busca compara título, categoria e resumo sem acento nem caixa', () => {
    const a = article({});
    expect(matchesArticle(a, '')).toBe(true);
    expect(matchesArticle(a, 'RECONHECEU')).toBe(true);
    expect(matchesArticle(a, 'controle de acesso')).toBe(true);
    expect(matchesArticle(a, 'tranquila')).toBe(true);
    expect(matchesArticle(a, 'interfone')).toBe(false);
  });
});
