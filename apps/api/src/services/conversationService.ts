import type {
  Citation,
  ConversationRecord,
  MessageRecord,
} from '@docuchat/shared';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { RagService } from './ragService.js';

export class ConversationService {
  private readonly ragService: RagService;

  constructor(ragService?: RagService) {
    this.ragService = ragService ?? new RagService();
  }

  async listConversations(
    userId: string,
    limit = 30,
    offset = 0,
  ): Promise<{ conversations: ConversationRecord[]; total: number }> {
    const supabase = getSupabaseAdmin();
    const safeLimit = Math.max(1, Math.min(limit, 100));
    const safeOffset = Math.max(0, offset);

    const { data, error, count } = await supabase
      .from('conversations')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit - 1);

    if (error) {
      throw new Error(`Failed to list conversations: ${error.message}`);
    }

    const conversations: ConversationRecord[] = (data ?? []).map((row) => ({
      id: row.id as string,
      userId: row.user_id as string,
      title: row.title as string,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
    }));

    return { conversations, total: count ?? conversations.length };
  }

  async createConversation(userId: string, title?: string): Promise<ConversationRecord> {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('conversations')
      .insert({
        user_id: userId,
        title: title?.trim() || 'New conversation',
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Failed to create conversation: ${error?.message ?? 'unknown error'}`);
    }

    return {
      id: data.id as string,
      userId: data.user_id as string,
      title: data.title as string,
      createdAt: data.created_at as string,
      updatedAt: data.updated_at as string,
    };
  }

  async getConversationWithMessages(
    userId: string,
    conversationId: string,
  ): Promise<{ conversation: ConversationRecord; messages: MessageRecord[] } | null> {
    const supabase = getSupabaseAdmin();

    const { data: conv, error: convError } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .single();

    if (convError || !conv) {
      return null;
    }

    const { data: msgs, error: msgError } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (msgError) {
      throw new Error(`Failed to load messages: ${msgError.message}`);
    }

    return {
      conversation: {
        id: conv.id as string,
        userId: conv.user_id as string,
        title: conv.title as string,
        createdAt: conv.created_at as string,
        updatedAt: conv.updated_at as string,
      },
      messages: (msgs ?? []).map((m) => ({
        id: m.id as string,
        conversationId: m.conversation_id as string,
        role: m.role as MessageRecord['role'],
        content: m.content as string,
        citations: (m.citations as Citation[] | null) ?? [],
        createdAt: m.created_at as string,
      })),
    };
  }

  async deleteConversation(userId: string, conversationId: string): Promise<boolean> {
    const supabase = getSupabaseAdmin();

    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .single();

    if (!existing) {
      return false;
    }

    const { error } = await supabase
      .from('conversations')
      .delete()
      .eq('id', conversationId)
      .eq('user_id', userId);

    if (error) {
      throw new Error(`Failed to delete conversation: ${error.message}`);
    }

    return true;
  }

  async askInConversation(params: {
    userId: string;
    conversationId: string;
    question: string;
    documentIds?: string[];
  }): Promise<{
    userMessage: MessageRecord;
    assistantMessage: MessageRecord;
    insufficientEvidence: boolean;
  } | null> {
    const existing = await this.getConversationWithMessages(
      params.userId,
      params.conversationId,
    );
    if (!existing) {
      return null;
    }

    const history = existing.messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const ragResult = await this.ragService.answerQuestion({
      userId: params.userId,
      question: params.question,
      documentIds: params.documentIds,
      history,
    });

    const supabase = getSupabaseAdmin();

    const { data: userMsgRow, error: userMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: params.conversationId,
        user_id: params.userId,
        role: 'user',
        content: params.question,
        citations: [],
      })
      .select('*')
      .single();

    if (userMsgErr || !userMsgRow) {
      throw new Error(`Failed to save user message: ${userMsgErr?.message ?? 'unknown error'}`);
    }

    const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: params.conversationId,
        user_id: params.userId,
        role: 'assistant',
        content: ragResult.answer,
        citations: ragResult.citations,
      })
      .select('*')
      .single();

    if (assistantMsgErr || !assistantMsgRow) {
      throw new Error(
        `Failed to save assistant message: ${assistantMsgErr?.message ?? 'unknown error'}`,
      );
    }

    // Update conversation updated_at and auto-title on first message
    const updatedTitle =
      existing.conversation.title === 'New conversation' && existing.messages.length === 0
        ? params.question.slice(0, 60) + (params.question.length > 60 ? '...' : '')
        : existing.conversation.title;

    await supabase
      .from('conversations')
      .update({
        title: updatedTitle,
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.conversationId)
      .eq('user_id', params.userId);

    return {
      userMessage: {
        id: userMsgRow.id as string,
        conversationId: userMsgRow.conversation_id as string,
        role: 'user',
        content: userMsgRow.content as string,
        citations: [],
        createdAt: userMsgRow.created_at as string,
      },
      assistantMessage: {
        id: assistantMsgRow.id as string,
        conversationId: assistantMsgRow.conversation_id as string,
        role: 'assistant',
        content: assistantMsgRow.content as string,
        citations: (assistantMsgRow.citations as Citation[] | null) ?? [],
        createdAt: assistantMsgRow.created_at as string,
      },
      insufficientEvidence: ragResult.insufficientEvidence,
    };
  }
}
