// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onSessionEnded } from '../../../api/client.ts';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, noContent, stubModuleApi } from '../../../test/api-stub.ts';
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
  files: [],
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

  describe('edição (articles:edit)', () => {
    const EDIT = ['articles:view', 'articles:edit'];
    /** API falsa com estado: a lista muda com as escritas. */
    function stubEditing(initial: Article[], onWrite?: (request: Request) => Response | undefined) {
      const items = [...initial];
      return stubModuleApi(EDIT, async (request, url) => {
        const id = url.pathname.split('/')[3];
        if (request.method === 'GET') {
          if (!id) return json(200, { items });
          return json(200, items.find((a) => a.id === id));
        }
        const refused = onWrite?.(request);
        if (refused) return refused;
        const i = items.findIndex((a) => a.id === id);
        if (request.method === 'DELETE') {
          items.splice(i, 1);
          return noContent();
        }
        const body = (await request.json()) as Partial<Article>;
        if (request.method === 'POST') {
          items.push(article({ ...body, id: 'novo' }));
          return json(201, items.at(-1));
        }
        items[i] = { ...items[i]!, ...body, revision: items[i]!.revision + 1 };
        return json(200, items[i]);
      });
    }
    const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const openArticle = async (action: string) => {
      fireEvent.click(await screen.findByRole('link', { name: /O acesso facial/ }));
      fireEvent.click(await screen.findByRole('button', { name: action }));
    };

    it('só leitura: sem "Novo artigo", sem filtro de situação e sem ações no artigo', async () => {
      const sent = stubArticles();
      renderAt('/articles/acesso', <AppRoutes />);
      await screen.findByRole('dialog');
      for (const name of ['Novo artigo', 'Editar', 'Desativar', 'Excluir']) expect(screen.queryByRole('button', { name })).toBeNull();
      expect(screen.queryByLabelText('Situação')).toBeNull();
      expect(callsOf(sent)).toEqual(['GET /api/articles']);
    });

    it('cria: aponta o que falta sem chamar a API; depois envia parágrafo e passos e avisa', async () => {
      const sent = stubEditing(ARTICLES);
      renderAt('/articles', <AppRoutes />);
      fireEvent.click(await screen.findByRole('button', { name: 'Novo artigo' }));
      click('Salvar artigo');
      expect(await screen.findAllByText('Preencha este campo.')).toHaveLength(6);
      expect(document.activeElement).toBe(screen.getByLabelText('Título'));
      expect(callsOf(sent).filter((c) => c.startsWith('POST'))).toEqual([]);

      type('Título', 'Artigo novo');
      type('Categoria', 'CFTV');
      type('Resumo', 'Resumo.');
      type('Introdução', 'Introdução.');
      type('Título da seção', 'Passos');
      type('Formato', 'items');
      type('Passos (um por linha)', 'Um.\n\n  Dois.  ');
      click('Adicionar seção');
      expect(document.activeElement).toBe(screen.getAllByLabelText('Título da seção')[1]);
      fireEvent.change(screen.getAllByLabelText('Título da seção')[1]!, { target: { value: 'Depois' } });
      type('Texto', 'Parágrafo.');
      click('Salvar artigo');

      expect(await screen.findByText('Artigo "Artigo novo" criado.')).toBeTruthy();
      expect(await screen.findByRole('link', { name: /Artigo novo/ })).toBeTruthy();
      const post = sent.find((r) => r.method === 'POST')!;
      expect(await post.json()).toEqual({
        title: 'Artigo novo', category: 'CFTV', icon: 'book', color: null, minutes: 3, summary: 'Resumo.', intro: 'Introdução.', active: true,
        sections: [{ title: 'Passos', items: ['Um.', 'Dois.'] }, { title: 'Depois', text: 'Parágrafo.' }],
      });
    });

    it('edita com a revision; no 409, Recarregar mantém o que foi escrito e salva com a revision nova', async () => {
      let conflict = true;
      const sent = stubEditing([article({ revision: 4, category: 'Mudou lá' })], () => {
        if (!conflict) return undefined;
        conflict = false;
        return apiError(409, 'REVISION_CONFLICT', 'Este registro mudou em outra sessão. Atualize e tente novamente.');
      });
      renderAt('/articles', <AppRoutes />);
      await openArticle('Editar');
      type('Título', 'Título meu');
      click('Salvar artigo');
      fireEvent.click(await screen.findByRole('button', { name: 'Recarregar' }));
      expect(await screen.findByText(/Versão atual carregada/)).toBeTruthy();
      expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe('Título meu');
      click('Salvar artigo');
      expect(await screen.findByText('Artigo "Título meu" salvo.')).toBeTruthy();
      await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/articles'));
      const patches = sent.filter((r) => r.method === 'PATCH');
      expect(patches).toHaveLength(2);
      const body = (await patches[1]!.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ revision: 4, title: 'Título meu', category: 'Mudou lá' });
      // Editar não mexe na situação.
      expect(body).not.toHaveProperty('active');
    });

    const PNG = { id: '00000000-0000-4000-8000-0000000000f1', name: 'Planta.png', mime: 'image/png' as const, sizeBytes: 2048, createdAt: '2026-12-24T12:00:00.000Z' };
    const choose = (...files: File[]) => fireEvent.change(screen.getByLabelText('Adicionar imagem ou PDF'), { target: { files } });

    it('salvar envia os arquivos escolhidos e remove os tirados; nada vai antes de salvar', async () => {
      const files = [PNG];
      const sent = stubEditing([article({ files })], (request) => {
        if (!request.url.includes('/files')) return undefined;
        return request.method === 'DELETE' ? noContent() : json(201, { ...PNG, id: '00000000-0000-4000-8000-0000000000f2', name: 'Manual.pdf', mime: 'application/pdf' });
      });
      renderAt('/articles', <AppRoutes />);
      await openArticle('Editar');
      click('Remover Planta.png');
      choose(new File(['%PDF-'], 'Manual.pdf', { type: 'application/pdf' }));
      expect(screen.getByRole('list', { name: 'Arquivos do artigo' }).textContent).toContain('Manual.pdf');
      expect(callsOf(sent)).toEqual(['GET /api/articles?status=all']);
      click('Salvar artigo');
      expect(await screen.findByText(/salvo\./)).toBeTruthy();
      expect(callsOf(sent).slice(1, 4)).toEqual(['PATCH /api/articles/acesso', `DELETE /api/articles/acesso/files/${PNG.id}`, 'POST /api/articles/acesso/files']);
    });

    it('artigo novo com arquivo recusado: o texto fica salvo, e salvar de novo não cria outro artigo', async () => {
      let refuse = true;
      const sent = stubEditing([], (request) => {
        if (!request.url.includes('/files')) return undefined;
        return refuse ? apiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Formato não aceito. Use PDF, JPG, PNG ou WebP.') : json(201, PNG);
      });
      renderAt('/articles', <AppRoutes />);
      fireEvent.click(await screen.findByRole('button', { name: 'Novo artigo' }));
      for (const label of ['Título', 'Categoria', 'Resumo', 'Introdução', 'Título da seção', 'Texto']) type(label, 'Texto fictício');
      choose(new File(['x'], 'foto.png', { type: 'image/png' }));
      click('Salvar artigo');
      expect(await screen.findByText(/O texto do artigo foi salvo/)).toBeTruthy();
      expect(screen.getByText('Formato não aceito. Use PDF, JPG, PNG ou WebP.')).toBeTruthy();
      refuse = false;
      click('Salvar artigo');
      expect(await screen.findByText('Artigo "Texto fictício" criado.')).toBeTruthy();
      expect(callsOf(sent).filter((c) => !c.startsWith('GET'))).toEqual(['POST /api/articles', 'POST /api/articles/novo/files', 'PATCH /api/articles/novo', 'POST /api/articles/novo/files']);
    });

    it('recusa na tela arquivo acima de 10 MB e mais de 10 arquivos', async () => {
      stubEditing(ARTICLES);
      renderAt('/articles', <AppRoutes />);
      fireEvent.click(await screen.findByRole('button', { name: 'Novo artigo' }));
      const big = new File(['x'], 'grande.pdf');
      Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
      choose(big);
      expect(screen.getByRole('alert').textContent).toBe('"grande.pdf" passa de 10 MB.');
      choose(...Array.from({ length: 11 }, (_, i) => new File(['x'], `${i}.png`)));
      expect(screen.getByRole('alert').textContent).toBe('Use até 10 arquivos por artigo.');
      expect(screen.queryByRole('list', { name: 'Arquivos do artigo' })).toBeNull();
    });

    it('leitura: a imagem aparece no artigo, o PDF vira botão; imagem que falha é pedida mais uma vez', async () => {
      const pdf = { ...PNG, id: '00000000-0000-4000-8000-0000000000f3', name: 'Manual.pdf', mime: 'application/pdf' as const };
      stubModuleApi(['articles:view'], (_, url) => {
        if (url.pathname === '/api/articles') return json(200, { items: [article({ files: [PNG, pdf] })] });
        return url.pathname.endsWith(PNG.id) ? new Response('png', { status: 200 }) : undefined;
      });
      renderAt('/articles/acesso', <AppRoutes />);
      const img = await screen.findByRole('img', { name: 'Planta' });
      expect(img.getAttribute('src')).toBe(`/api/articles/acesso/files/${PNG.id}`);
      expect(screen.getByRole('button', { name: 'Manual.pdf (PDF)' })).toBeTruthy();
      fireEvent.error(img);
      await waitFor(() => expect(screen.getByRole('img', { name: 'Planta' }).getAttribute('src')).toContain('?retry=1'));
      fireEvent.error(screen.getByRole('img', { name: 'Planta' }));
      expect(await screen.findByText('Não foi possível abrir a imagem Planta.png.')).toBeTruthy();
    });

    it('fechar com texto não salvo pede confirmação; sem mudança, fecha direto', async () => {
      stubEditing(ARTICLES);
      renderAt('/articles', <AppRoutes />);
      fireEvent.click(await screen.findByRole('button', { name: 'Novo artigo' }));
      click('Cancelar');
      expect(screen.queryByRole('dialog')).toBeNull();
      click('Novo artigo');
      type('Título', 'Rascunho');
      click('Fechar janela');
      expect(screen.getByRole('alert').textContent).toBe('Descartar o que você escreveu?');
      click('Continuar editando');
      expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe('Rascunho');
      click('Cancelar');
      click('Descartar');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('desativa, acha em "Desativados" e reativa', async () => {
      const sent = stubEditing(ARTICLES);
      renderAt('/articles', <AppRoutes />);
      await openArticle('Desativar');
      expect(await screen.findByText(/desativado\. Ele continua/)).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole('link', { name: /O acesso facial/ })).toBeNull());
      type('Situação', 'inactive');
      await openArticle('Reativar');
      expect(await screen.findByText(/reativado\./)).toBeTruthy();
      expect(await screen.findByText('Nenhum artigo desativado.')).toBeTruthy();
      const bodies = await Promise.all(sent.filter((r) => r.method === 'PATCH').map((r) => r.json()));
      expect(bodies).toEqual([{ revision: 1, active: false }, { revision: 2, active: true }]);
    });

    it('exclui só depois de confirmar', async () => {
      const sent = stubEditing(ARTICLES);
      renderAt('/articles', <AppRoutes />);
      await openArticle('Excluir');
      click('Manter artigo');
      expect(callsOf(sent).filter((c) => c.startsWith('DELETE'))).toEqual([]);
      click('Excluir');
      click('Excluir de vez');
      expect(await screen.findByText(/excluído\./)).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole('link', { name: /O acesso facial/ })).toBeNull());
      expect(callsOf(sent)).toContain('DELETE /api/articles/acesso');
    });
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
