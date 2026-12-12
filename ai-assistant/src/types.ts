export interface AssistantProduct {
  id: number;
  code: string;
  name: string;
  price: number;
  status: 'В наличии' | 'Под заказ';
  category: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface RecommendedProductCard {
  code: string;
  name: string;
  price: number;
  status: 'В наличии' | 'Под заказ';
  category: string;
}

export interface AssistantChatResponse {
  reply: string;
  products: RecommendedProductCard[];
  model: string;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface AssistantHealthResponse {
  ok: boolean;
  configured: boolean;
  model: string;
  catalogItems: number;
  categoriesCount: number;
  allowedOriginsConfigured: boolean;
}
