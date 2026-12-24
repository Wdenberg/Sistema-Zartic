import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { downloadFile, fileUrl, type Article, type ArticleFile } from '../api.ts';

/** Na leitura do artigo: as imagens abertas na página e os PDFs para baixar (RF-75). */
export function ArticleFiles({ article }: { article: Article }) {
  const download = useMutation({
    mutationFn: async (file: ArticleFile) => downloadBlob(file.name, await downloadFile(article.id, file.id)),
  });
  const images = article.files.filter((f) => f.mime !== 'application/pdf');
  const documents = article.files.filter((f) => f.mime === 'application/pdf');
  return (
    <>
      {images.map((file) => (
        <ArticleImage key={file.id} articleId={article.id} file={file} />
      ))}
      {documents.length > 0 && (
        <section>
          <h3>Documentos</h3>
          <ul className="article-documents">
            {documents.map((file) => (
              <li key={file.id}>
                <button type="button" className="button secondary" disabled={download.isPending} onClick={() => download.mutate(file)}>
                  {file.name} (PDF)
                </button>
              </li>
            ))}
          </ul>
          {download.isError && <ErrorNotice error={download.error} />}
        </section>
      )}
    </>
  );
}

/**
 * O `<img>` não passa pelo cliente da API, então não renova a sessão vencida. Se falhar, uma leitura pelo cliente a
 * renova, e a imagem é pedida mais uma vez.
 */
function ArticleImage({ articleId, file }: { articleId: string; file: ArticleFile }) {
  const [attempt, setAttempt] = useState<'first' | 'retry' | 'failed'>('first');
  if (attempt === 'failed') return <p className="article-image-error">Não foi possível abrir a imagem {file.name}.</p>;
  const url = fileUrl(articleId, file.id);
  return (
    <img
      className="article-image"
      src={attempt === 'retry' ? `${url}?retry=1` : url}
      alt={file.name.replace(/\.[a-z0-9]+$/i, '')}
      onError={() => {
        if (attempt === 'retry') return setAttempt('failed');
        downloadFile(articleId, file.id).then(
          () => setAttempt('retry'),
          () => setAttempt('failed'),
        );
      }}
    />
  );
}
