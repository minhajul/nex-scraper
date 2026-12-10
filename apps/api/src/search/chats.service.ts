import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Answer, AskResponse, ChatSummary, SavedChat } from '@nex/shared';
import { DatabaseError } from 'pg';
import { JobsService } from '../scrape/jobs.service';
import { AskOptions, AskService, askCancelled } from './ask.service';
import { countAsk } from './ask-limit';

/** A chat holds at most this many questions; the API replays them all with each new one. */
export const MAX_CHAT_TURNS = 10;

const SUMMARY_SQL = `
  SELECT c.id, c.title, c.job_id, COALESCE(j.title, j.url) AS job_title, c.created_at, c.updated_at,
         (SELECT count(*) FROM chat_turns t WHERE t.chat_id = c.id)::int AS turn_count
  FROM chats c LEFT JOIN jobs j ON j.id = c.job_id`;

/** First line of the first question, shortened, as the chat's title. */
function titleFrom(question: string): string {
  const line = question.trim().split('\n')[0];
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function toSummary(row: Record<string, unknown>): ChatSummary {
  return {
    id: row.id as string,
    title: row.title as string,
    jobId: (row.job_id as string | null) ?? null,
    jobTitle: (row.job_title as string | null) ?? null,
    turnCount: row.turn_count as number,
    createdAt: (row.created_at as Date).toISOString(),
    updatedAt: (row.updated_at as Date).toISOString(),
  };
}

/** Saved Ask chats: each question and answer is stored, and follow-ups replay them. */
@Injectable()
export class ChatsService {
  constructor(
    private readonly jobs: JobsService,
    private readonly askService: AskService,
  ) {}

  /**
   * Answers a question in a saved chat. Without `chatId` a new chat is started
   * (about `jobId` when given); it is saved only once the first answer exists.
   * Questions that go to Claude count against the asker's hourly limit. When
   * `signal` aborts (the asker left), Claude is stopped and nothing is saved.
   */
  async ask(
    question: string,
    ownerId: string,
    options: { chatId?: string; jobId?: string; topK?: number; signal?: AbortSignal } = {},
  ): Promise<AskResponse> {
    const askOptions: AskOptions = {
      signal: options.signal,
      beforeAnswer: () => countAsk(this.jobs.pool, ownerId),
    };
    if (!options.chatId) {
      // A chat about one scrape must be about the owner's own scrape.
      if (options.jobId && !(await this.jobs.getJob(options.jobId, ownerId))) {
        throw new NotFoundException('Scrape not found');
      }
      const answer = await this.askService.ask(question, ownerId, options.topK, [], options.jobId, askOptions);
      if (options.signal?.aborted) throw askCancelled();
      const chatId = await this.transaction(async (query) => {
        const created = await query(`INSERT INTO chats (owner_id, job_id, title) VALUES ($1, $2, $3) RETURNING id`, [
          ownerId,
          options.jobId ?? null,
          titleFrom(question),
        ]);
        const id = created.rows[0].id as string;
        await this.insertTurn(query, id, 0, answer);
        return id;
      });
      return { ...answer, chatId };
    }

    const chat = await this.get(ownerId, options.chatId);
    if (!chat) throw new NotFoundException('Chat not found');
    if (chat.turns.length >= MAX_CHAT_TURNS) {
      throw new ConflictException(
        `This chat already has ${MAX_CHAT_TURNS} questions. Start a new chat to keep asking.`,
      );
    }
    const history = chat.turns.map(({ question: q, answer, sourceIds }) => ({ question: q, answer, sourceIds }));
    const answer = await this.askService.ask(
      question,
      ownerId,
      options.topK,
      history,
      chat.jobId ?? undefined,
      askOptions,
    );
    if (options.signal?.aborted) throw askCancelled();
    await this.transaction(async (query) => {
      await this.insertTurn(query, chat.id, chat.turns.length, answer);
      await query(`UPDATE chats SET updated_at = now() WHERE id = $1`, [chat.id]);
    });
    return { ...answer, chatId: chat.id };
  }

  async list(ownerId: string, limit = 50, offset = 0): Promise<ChatSummary[]> {
    const result = await this.jobs.pool.query(
      `${SUMMARY_SQL} WHERE c.owner_id = $1 ORDER BY c.updated_at DESC, c.id DESC LIMIT $2 OFFSET $3`,
      [ownerId, limit, offset],
    );
    return result.rows.map(toSummary);
  }

  async get(ownerId: string, chatId: string): Promise<SavedChat | null> {
    const chat = await this.jobs.pool.query(`${SUMMARY_SQL} WHERE c.id = $1 AND c.owner_id = $2`, [chatId, ownerId]);
    if (!chat.rows[0]) return null;
    const turns = await this.jobs.pool.query(
      `SELECT question, answer, citations, source_ids, created_at FROM chat_turns WHERE chat_id = $1 ORDER BY position`,
      [chatId],
    );
    return {
      ...toSummary(chat.rows[0]),
      turns: turns.rows.map((row) => ({
        question: row.question,
        answer: row.answer,
        citations: row.citations,
        sourceIds: row.source_ids,
        createdAt: (row.created_at as Date).toISOString(),
      })),
    };
  }

  async delete(ownerId: string, chatId: string): Promise<void> {
    const result = await this.jobs.pool.query(`DELETE FROM chats WHERE id = $1 AND owner_id = $2`, [chatId, ownerId]);
    if (result.rowCount !== 1) throw new NotFoundException('Chat not found');
  }

  private insertTurn(query: Query, chatId: string, position: number, answer: Answer) {
    return query(
      `INSERT INTO chat_turns (chat_id, position, question, answer, citations, source_ids) VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [chatId, position, answer.question, answer.answer, JSON.stringify(answer.citations), answer.sourceIds],
    );
  }

  private async transaction<T>(work: (query: Query) => Promise<T>): Promise<T> {
    const client = await this.jobs.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work((sql, params) => client.query(sql, params));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error instanceof DatabaseError && error.code === '23505') {
        // Another question in the same chat was saved first.
        throw new ConflictException('This chat changed while you were asking. Reload it and try again.');
      }
      if (error instanceof DatabaseError && error.code === '23503') {
        throw new BadRequestException('Unknown owner or scrape for this chat.');
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

type Query = (sql: string, params: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
