import { Injectable } from '@nestjs/common';
import { createCleanverse, type CleanverseAdapter } from '@cleanace/cleanverse';

@Injectable()
export class CleanverseService {
  readonly client: CleanverseAdapter;

  constructor() {
    this.client = createCleanverse({
      mode: (process.env.CLEANVERSE_MODE as 'mock' | 'live') || 'mock',
      baseUrl: process.env.CLEANVERSE_BASE_URL,
      apiId: process.env.CLEANVERSE_API_ID,
      apiKey: process.env.CLEANVERSE_API_KEY,
    });
  }

  get mode(): 'mock' | 'live' {
    return (process.env.CLEANVERSE_MODE as 'mock' | 'live') || 'mock';
  }
}
