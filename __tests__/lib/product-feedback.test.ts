import {
  feedbackTopicLabel,
  normalizeFeedbackTopic,
  suggestedFeedbackTopic,
} from '@/lib/product-feedback'

describe('product feedback topics', () => {
  it('normalizes legacy agent topic and known features', () => {
    expect(normalizeFeedbackTopic('agent')).toBe('agents')
    expect(normalizeFeedbackTopic('Properties')).toBe('properties')
    expect(normalizeFeedbackTopic('unknown')).toBeNull()
  })

  it('suggests a feature from the current path', () => {
    expect(suggestedFeedbackTopic('/acme/properties')).toBe('properties')
    expect(suggestedFeedbackTopic('/admin/ai-workforce')).toBe('agents')
    expect(suggestedFeedbackTopic('/acme/dashboard')).toBe('tidyflow')
  })

  it('labels topics for the admin table', () => {
    expect(feedbackTopicLabel('agent')).toBe('AI Workforce')
    expect(feedbackTopicLabel('invoices')).toBe('Invoices')
  })
})
