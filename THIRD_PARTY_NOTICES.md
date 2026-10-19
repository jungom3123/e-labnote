# 제3자 구성요소 고지

> 상태: 자동 생성(ops/product/notices.py) · 관련 문서: [설치·운영 안내서](docs/product-package/install-and-operations.md)

케미존 전자연구노트 서버는 아래 오픈소스 구성요소를 포함하거나 설치 과정에서 내려받습니다. 각 구성요소의 저작권과 라이선스 전문은 해당 프로젝트에 있으며, 설치된 패키지 폴더(`backend/.venv/Lib/site-packages/*.dist-info`, `frontend/node_modules/*/LICENSE`)에도 들어 있습니다.

## 내장 데이터베이스

| 구성요소 | 라이선스 | 비고 |
|---|---|---|
| PostgreSQL 16.x (pgserver 패키지에 포함된 실행 파일) | PostgreSQL License | https://www.postgresql.org/about/licence/ |

## 서버(Python)

| 패키지 | 버전 | 라이선스 | 출처 |
|---|---|---|---|
| asgiref | 3.12.1 | BSD License | https://github.com/django/asgiref/ |
| cffi | 2.1.1 | MIT-0 | https://github.com/python-cffi/cffi |
| cheroot | 11.1.2 | BSD License | https://cheroot.cherrypy.dev |
| cryptography | 50.0.2 | Apache-2.0 OR BSD-3-Clause | https://github.com/pyca/cryptography |
| Django | 5.2.18 | BSD-3-Clause | https://www.djangoproject.com/ |
| djangorestframework | 3.16.1 | BSD License | https://www.django-rest-framework.org/ |
| fasteners | 0.20 | Apache-2.0 | https://github.com/harlowja/fasteners |
| jaraco.functools | 4.6.0 | MIT | https://github.com/jaraco/jaraco.functools |
| more-itertools | 11.1.0 | MIT | https://github.com/more-itertools/more-itertools |
| pgserver | 0.1.4 | Apache-2.0 | https://github.com/orm011/pgserver |
| platformdirs | 4.12.4 | MIT | https://github.com/tox-dev/platformdirs |
| psutil | 7.2.2 | BSD-3-Clause | https://github.com/giampaolo/psutil |
| psycopg-binary | 3.2.13 | LGPL-3.0-only | https://psycopg.org/psycopg3/ |
| psycopg | 3.2.13 | LGPL-3.0-only | https://psycopg.org/psycopg3/ |
| pycparser | 3.0 | BSD-3-Clause | https://github.com/eliben/pycparser |
| pypdf | 5.9.0 | BSD-3-Clause | https://github.com/py-pdf/pypdf |
| sqlparse | 0.6.0 | BSD License | https://github.com/andialbrecht/sqlparse |
| typing_extensions | 4.16.0 | PSF-2.0 | https://github.com/python/typing_extensions |
| tzdata | 2026.5 | Apache-2.0 | https://github.com/python/tzdata |

psycopg는 LGPL-3.0입니다. 수정하지 않고 별도 패키지로 동적으로 불러 쓰며, 사용자는 같은 버전대의 다른 psycopg로 바꿔 설치할 수 있습니다.

## 화면(브라우저로 전달되는 JavaScript)

| 패키지 | 버전 | 라이선스 | 출처 |
|---|---|---|---|
| @floating-ui/core | 1.8.0 | MIT | https://www.npmjs.com/package/@floating-ui/core |
| @floating-ui/dom | 1.8.0 | MIT | https://www.npmjs.com/package/@floating-ui/dom |
| @floating-ui/utils | 0.2.12 | MIT | https://www.npmjs.com/package/@floating-ui/utils |
| @tiptap/core | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/core |
| @tiptap/extension-blockquote | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-blockquote |
| @tiptap/extension-bold | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-bold |
| @tiptap/extension-bubble-menu | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-bubble-menu |
| @tiptap/extension-bullet-list | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-bullet-list |
| @tiptap/extension-code | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-code |
| @tiptap/extension-code-block | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-code-block |
| @tiptap/extension-document | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-document |
| @tiptap/extension-dropcursor | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-dropcursor |
| @tiptap/extension-floating-menu | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-floating-menu |
| @tiptap/extension-gapcursor | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-gapcursor |
| @tiptap/extension-hard-break | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-hard-break |
| @tiptap/extension-heading | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-heading |
| @tiptap/extension-horizontal-rule | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-horizontal-rule |
| @tiptap/extension-italic | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-italic |
| @tiptap/extension-link | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-link |
| @tiptap/extension-list | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-list |
| @tiptap/extension-list-item | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-list-item |
| @tiptap/extension-list-keymap | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-list-keymap |
| @tiptap/extension-ordered-list | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-ordered-list |
| @tiptap/extension-paragraph | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-paragraph |
| @tiptap/extension-strike | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-strike |
| @tiptap/extension-subscript | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-subscript |
| @tiptap/extension-superscript | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-superscript |
| @tiptap/extension-table | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-table |
| @tiptap/extension-text | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-text |
| @tiptap/extension-underline | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extension-underline |
| @tiptap/extensions | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/extensions |
| @tiptap/pm | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/pm |
| @tiptap/react | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/react |
| @tiptap/starter-kit | 3.32.0 | MIT | https://www.npmjs.com/package/@tiptap/starter-kit |
| @types/prop-types | 15.7.15 | MIT | https://www.npmjs.com/package/@types/prop-types |
| @types/react | 18.3.31 | MIT | https://www.npmjs.com/package/@types/react |
| @types/react-dom | 18.3.7 | MIT | https://www.npmjs.com/package/@types/react-dom |
| @types/use-sync-external-store | 0.0.6 | MIT | https://www.npmjs.com/package/@types/use-sync-external-store |
| csstype | 3.2.3 | MIT | https://www.npmjs.com/package/csstype |
| fast-equals | 5.4.5 | MIT | https://www.npmjs.com/package/fast-equals |
| js-tokens | 4.0.0 | MIT | https://www.npmjs.com/package/js-tokens |
| linkifyjs | 4.3.3 | MIT | https://www.npmjs.com/package/linkifyjs |
| loose-envify | 1.4.0 | MIT | https://www.npmjs.com/package/loose-envify |
| orderedmap | 2.1.1 | MIT | https://www.npmjs.com/package/orderedmap |
| prosemirror-changeset | 2.4.4 | MIT | https://www.npmjs.com/package/prosemirror-changeset |
| prosemirror-commands | 1.7.2 | MIT | https://www.npmjs.com/package/prosemirror-commands |
| prosemirror-dropcursor | 1.8.4 | MIT | https://www.npmjs.com/package/prosemirror-dropcursor |
| prosemirror-gapcursor | 1.4.1 | MIT | https://www.npmjs.com/package/prosemirror-gapcursor |
| prosemirror-history | 1.5.1 | MIT | https://www.npmjs.com/package/prosemirror-history |
| prosemirror-inputrules | 1.5.1 | MIT | https://www.npmjs.com/package/prosemirror-inputrules |
| prosemirror-keymap | 1.2.3 | MIT | https://www.npmjs.com/package/prosemirror-keymap |
| prosemirror-model | 1.25.12 | MIT | https://www.npmjs.com/package/prosemirror-model |
| prosemirror-schema-list | 1.5.1 | MIT | https://www.npmjs.com/package/prosemirror-schema-list |
| prosemirror-state | 1.4.4 | MIT | https://www.npmjs.com/package/prosemirror-state |
| prosemirror-tables | 1.8.5 | MIT | https://www.npmjs.com/package/prosemirror-tables |
| prosemirror-transform | 1.12.2 | MIT | https://www.npmjs.com/package/prosemirror-transform |
| prosemirror-view | 1.42.6 | MIT | https://www.npmjs.com/package/prosemirror-view |
| react | 18.3.1 | MIT | https://www.npmjs.com/package/react |
| react-dom | 18.3.1 | MIT | https://www.npmjs.com/package/react-dom |
| rope-sequence | 1.3.4 | MIT | https://www.npmjs.com/package/rope-sequence |
| scheduler | 0.23.2 | MIT | https://www.npmjs.com/package/scheduler |
| use-sync-external-store | 1.7.0 | MIT | https://www.npmjs.com/package/use-sync-external-store |
| w3c-keyname | 2.2.8 | MIT | https://www.npmjs.com/package/w3c-keyname |
