import { z } from 'zod';

type JsonSchema = {
  type: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  additionalProperties?: boolean;
};

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodDefault) {
    return unwrap(schema._def.innerType);
  }
  if (schema instanceof z.ZodEffects) {
    return unwrap(schema._def.schema);
  }
  return schema;
}

function fromZod(schema: z.ZodTypeAny): JsonSchema {
  const inner = unwrap(schema);
  if (inner instanceof z.ZodString) return { type: 'string' };
  if (inner instanceof z.ZodNumber) return { type: 'number' };
  if (inner instanceof z.ZodBoolean) return { type: 'boolean' };
  if (inner instanceof z.ZodEnum) return { type: 'string', enum: inner._def.values };
  if (inner instanceof z.ZodArray) return { type: 'array', items: fromZod(inner._def.type) };
  if (inner instanceof z.ZodObject) {
    const shape = inner._def.shape();
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const [key, value] of Object.entries(shape)) {
      properties[key] = fromZod(value as z.ZodTypeAny);
      const field = value as z.ZodTypeAny;
      if (!(field instanceof z.ZodOptional) && !(field instanceof z.ZodDefault)) {
        required.push(key);
      }
    }
    return { type: 'object', properties, required, additionalProperties: false };
  }
  return { type: 'object', additionalProperties: true };
}

export function zodToToolParameters(schema: z.ZodTypeAny): JsonSchema {
  return fromZod(schema);
}
