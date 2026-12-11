import { describe, expect, it } from 'vitest';
import content from './content/articles.json' with { type: 'json' };
import { ArticlesService, loadArticles } from './articles.service.js';

const clone = () => structuredClone(content) as unknown as Record<string, unknown>[];

describe('Artigos 360 (RF-70)', () => {
  it('o conteúdo versionado é válido e mantém os 8 artigos da versão Sites, na mesma ordem', () => {
    const articles = loadArticles();
    expect(articles.map((a) => a.id)).toEqual(['acesso', 'cameras', 'chamado', 'portao', 'pendencias', 'rede', 'cadastro', 'privacidade']);
    expect(articles[0]).toMatchObject({ title: 'O acesso facial não reconheceu. E agora?', category: 'Controle de acesso', icon: 'access', color: 'gold', minutes: 3 });
    // Seção em lista e seção em parágrafo, como as tuplas da versão Sites.
    expect(articles[0]?.sections[0]).toMatchObject({ title: 'Antes de tentar novamente', items: expect.arrayContaining([expect.any(String)]) });
    expect(articles[0]?.sections[1]).toEqual({
      title: 'Se o problema continuar',
      text: 'Solicite o procedimento alternativo de acesso definido pelo condomínio. Informe à Zartic o local, o horário e se o problema afeta uma pessoa ou todos os usuários.',
    });
    // Cor vazia na versão Sites vira `null`.
    expect(articles.find((a) => a.id === 'cameras')?.color).toBeNull();
  });

  it('conteúdo inválido impede o boot, com o caminho do erro', () => {
    const missingTitle = clone();
    delete missingTitle[1]?.title;
    expect(() => loadArticles(missingTitle)).toThrow(/content\/articles\.json[\s\S]*title/);

    const unknownField = clone();
    if (unknownField[0]) unknownField[0].body = 'campo fora do formato';
    expect(() => loadArticles(unknownField)).toThrow(/Conteúdo de artigos inválido/);

    const badSection = clone();
    if (badSection[0]) badSection[0].sections = [{ title: 'Seção sem corpo' }];
    expect(() => loadArticles(badSection)).toThrow(/Conteúdo de artigos inválido/);
  });

  it('ids repetidos impedem o boot', () => {
    const repeated = clone();
    if (repeated[1]) repeated[1].id = 'acesso';
    expect(() => loadArticles(repeated)).toThrow(/Id de artigo repetido: acesso/);
  });

  it('o serviço devolve todos os artigos, e o conteúdo carregado não muda', () => {
    const articles = loadArticles();
    const service = new ArticlesService(articles);
    expect(service.all().items).toHaveLength(8);
    expect(Object.isFrozen(articles)).toBe(true);
  });
});
