/**
 * Configurações globais da Galeria de Ícones - Estande SBB
 */
const CONFIG = {
  ROOT_FOLDER_ID: '13v-CVuWEh69HXGBR7A4H6s0hdkQx0tDl',
  IGNORED_FOLDERS: ['documentação', 'documentacao', 'docs', 'backup'],
  SUPPORTED_MIME_TYPES: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml'
  ],
  APP_TITLE: 'Catálogo de Ícones 3D Isométricos',
  APP_SUBTITLE: 'Estande SBB — Clique em qualquer ícone para visualizar em tamanho real, baixar ou compartilhar.',
  CACHE_KEY: 'BD_ICONES_CATALOGO_V2',
  CACHE_TTL_SECONDS: 600, // 10 minutos
  EMAIL_SUBJECT_PREFIX: '[Catálogo de Ícones SBB] ',

  // Deduplicação exata por hash
  ENABLE_HASH_DEDUP: false,
  HASH_ALGORITHM: Utilities.DigestAlgorithm.SHA_256,
  MAX_HASH_BYTES: 15 * 1024 * 1024, // 15 MB por arquivo
  DUP_GROUP_PREFIX: 'DUP-',

  // Segurança para mover para Lixeira (opcional: deixe vazio para liberar no WebApp)
  ADMIN_EMAILS: []
};
