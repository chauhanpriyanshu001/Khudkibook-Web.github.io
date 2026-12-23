'use strict';

const INSTAGRAM_URL = 'https://www.instagram.com/khudkibook/';

function renderMissingBookActions() {
  return `<div class="kb-book-empty-actions" style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;margin-top:18px;">
                            <a href="/contact" style="display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:12px 20px;border:2px solid var(--accent);border-radius:12px;background:#f4e8de;color:var(--accent);font-weight:700;text-decoration:none;">Request this book</a>
                            <a href="${INSTAGRAM_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 20px;border:2px solid var(--accent);border-radius:12px;background:#fff;color:var(--accent);font-weight:700;text-decoration:none;"><i class="fab fa-instagram" aria-hidden="true"></i> Follow on Instagram for updates</a>
                        </div>`;
}

function rewriteUnavailableBookUi(input) {
  let html = String(input || '');
  const changes = { labels: 0, headings: 0, requests: 0, instagram: 0 };

  html = html.replace(
    /(<button\b(?=[^>]*data-modal-id=["']modal-book["'])[^>]*>[\s\S]*?)Book\s*\((?:not listed|soon)\)([\s\S]*?<\/button>)/gi,
    (_match, before, after) => {
      changes.labels++;
      return `${before}Book (Coming Soon)${after}`;
    }
  );

  const modalMarker = /id=(["'])modal-book\1/i.exec(html);
  if (!modalMarker) return { html, changes };

  const modalStart = modalMarker.index;
  const modalTail = html.slice(modalStart);
  const nextModal = /id=(["'])modal-(?:gujbook|papers|solutions|other)\1/i.exec(modalTail.slice(modalMarker[0].length));
  const modalEnd = nextModal
    ? modalStart + modalMarker[0].length + nextModal.index
    : html.length;
  let bookModal = html.slice(modalStart, modalEnd);
  const emptyHeading = /No verified English textbook is linked yet/i;
  if (emptyHeading.test(bookModal)) {
    changes.headings++;
    bookModal = bookModal.replace(emptyHeading, 'No verified English textbook is available yet');
  }
  if (!/No verified English textbook is available yet/i.test(bookModal)) return { html, changes };

  const actions = renderMissingBookActions();
  const actionBlock = /<div\b[^>]*class=["'][^"']*\bkb-book-empty-actions\b[^"']*["'][^>]*>[\s\S]*?<\/div>/i;
  if (actionBlock.test(bookModal)) {
    bookModal = bookModal.replace(
      /(<a\b(?=[^>]*href=["']\/contact["'])[^>]*>)[\s\S]*?(<\/a>)/i,
      (match, open, close) => {
        if (!/Request this book/i.test(match)) changes.requests++;
        return `${open}Request this book${close}`;
      }
    );
    if (!/Follow on Instagram for updates/i.test(bookModal)) {
      bookModal = bookModal.replace(actionBlock, (block) => {
        changes.instagram++;
        return block.replace(/<\/div>\s*$/i, `\n                            <a href="${INSTAGRAM_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 20px;border:2px solid var(--accent);border-radius:12px;background:#fff;color:var(--accent);font-weight:700;text-decoration:none;"><i class="fab fa-instagram" aria-hidden="true"></i> Follow on Instagram for updates</a>\n                        </div>`);
      });
    }
  } else {
    const contactLink = /<a\b(?=[^>]*href=["']\/contact["'])[^>]*>\s*Request this (?:study material|book)\s*<\/a>/i;
    if (contactLink.test(bookModal)) {
      changes.requests++;
      changes.instagram++;
      bookModal = bookModal.replace(contactLink, actions);
    } else {
      const paragraphEnd = bookModal.search(/<\/p>/i);
      if (paragraphEnd >= 0) {
        changes.requests++;
        changes.instagram++;
        const insertAt = paragraphEnd + 4;
        bookModal = `${bookModal.slice(0, insertAt)}\n${actions}${bookModal.slice(insertAt)}`;
      }
    }
  }

  html = `${html.slice(0, modalStart)}${bookModal}${html.slice(modalEnd)}`;
  return { html, changes };
}

module.exports = { INSTAGRAM_URL, renderMissingBookActions, rewriteUnavailableBookUi };
