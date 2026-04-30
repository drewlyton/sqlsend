import type {
  SendProvider,
  SendParams,
  SendResult,
  TemplateVariable,
  TemplateInfo,
  TestResult,
  RecipientColumn,
} from '../types'

/**
 * Stub Postmark provider. Full implementation will be added in a future slice.
 */
export class PostmarkProvider implements SendProvider {
  async testConnection(): Promise<TestResult> {
    throw new Error('Postmark provider not yet implemented')
  }

  getRequiredRecipientColumns(): RecipientColumn[] {
    return [
      { name: 'email', description: 'Recipient email address' },
    ]
  }

  async getTemplateVariables(_templateId: string): Promise<TemplateVariable[] | null> {
    return null
  }

  async send(_params: SendParams): Promise<SendResult> {
    throw new Error('Postmark provider not yet implemented')
  }

  async sendBatch(_params: SendParams[]): Promise<SendResult[]> {
    throw new Error('Postmark provider not yet implemented')
  }

  async listTemplates(): Promise<TemplateInfo[] | null> {
    return null
  }
}
