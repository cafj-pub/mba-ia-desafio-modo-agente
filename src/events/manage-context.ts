/**
 * Contexto da página de gestão `/org/events/:id`, repassado às seções de W4
 * (painel F07, check-in F05, cancelamento F06) e a `renderManagePage` (src/events/views.ts).
 */
import type { User } from '../auth/types.js';
import type { Db } from '../db/pool.js';
import type { EventRow } from './types.js';

/** Mensagem destinada a uma seção (`kind` identifica a dona: 'checkin', 'cancel', ...). */
export type ManageFlash = { kind: string; message: string; ok?: boolean };

export type ManageCtx = {
  db: Db;
  /** Evento já carregado com `getOwnedEvent` (dono = organizador logado). */
  event: EventRow;
  /** Organizador logado (usado no layout da página). */
  user: User | null;
  flash?: ManageFlash;
};
