import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ApiResponse } from '@pon/shared';

import { ApiService } from '../../../core/api/api.service';

export interface AssistantRow {
  id?: string;
  label: string;
  value?: string;
  href?: string;
}

export interface AssistantAnswer {
  matched: boolean;
  tool: string | null;
  answer: string;
  rows?: AssistantRow[];
  /** Which records the figures came from, so an answer can be checked. */
  source?: string;
  confidence: number;
  suggestions?: string[];
}

export interface AssistantSuggestion {
  tool: string;
  example: string;
  description: string;
}

@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly api = inject(ApiService);

  ask(question: string): Observable<ApiResponse<AssistantAnswer>> {
    return this.api.post<AssistantAnswer>('/assistant/ask', { question });
  }

  suggestions(): Observable<ApiResponse<AssistantSuggestion[]>> {
    return this.api.get<AssistantSuggestion[]>('/assistant/suggestions');
  }
}
