# Leitor — V1 experimental

Aplicativo pessoal de leitura da saga, com três áreas: Capítulos, Audiolivro e Anexos. HTML/CSS/JS sem dependências externas. Arquitetura estática inspirada na Central, sem copiar código não auditado.

## Executar
Na raiz, execute `python -m http.server 8000` e abra http://localhost:8000. Para PWA no iPhone, publique em HTTPS com acesso privado. Não publique o manuscrito nem o backup como arquivos estáticos. O repositório privado não torna automaticamente a hospedagem privada.

## Conteúdo
Em Ajustes, importe examples/acervo.json. É conteúdo demonstrativo, não oficial. O formato versionado contém title, description, chapters e annexes. Cada capítulo e anexo tem id único, title e blocks. Blocos aceitos: {type:"text",text:"..."}, {type:"image",src:"data:image/png;base64,...",alt:"...",caption:"..."}, {type:"link",url:"https://...",text:"..."}. Capítulos podem incluir annexes (IDs) e audio (data:audio/mpeg;base64,...). Áudio é importado, não gerado pelo aplicativo. Vídeos podem ser referenciados por link, não baixados. Limite inicial de importação: 100 MB; volumes longos exigirão armazenamento de mídia separado.

IndexedDB armazena o acervo, ajustes, progresso e posição de áudio. Exportar backup em Ajustes. Importar outro pacote substitui o acervo após confirmação; backup do app restaura também progresso. Dados não são criptografados pelo app nem sincronizados entre dispositivos. Cache offline da interface após primeira visita online bem-sucedida. Não há serviço de IA ou telemetria.

## Homologação pendente
- Abrir todas as telas em Safari físico e navegador de desktop.
- Importar exemplo, navegar, concluir capítulo, retomar leitura e recarregar.
- Importar mídia real pequena, verificar imagem, áudio, velocidade, retomada e segundo plano.
- Testar rejeição de JSON inválido e referências inexistentes, cancelamento, exportação/restauração.
- Testar instalação PWA e reabertura em modo avião.
- Configurar hospedagem HTTPS privada e verificar bloqueio sem sessão antes de usar conteúdo real.
- Avaliar qualidade/custo de geração da narração e armazenamento de audiolivros longos.

Não contém manuscrito oficial, ilustrações oficiais ou narrações. Verificação de sintaxe JS realizada; testes funcionais e publicação ainda pendentes.
