import {
  TOOL_ASK_CLARIFICATION_DESCRIPTION,
  TOOL_ASK_CLARIFICATION_PARAM_OPTIONS_DESCRIPTION,
  TOOL_ASK_CLARIFICATION_PARAM_QUESTION_DESCRIPTION,
  TOOL_CREATE_TEMPLATE_DESCRIPTION,
  TOOL_CREATE_TEMPLATE_PARAM_IMAGES_DESCRIPTION,
  TOOL_CREATE_TEMPLATE_PARAM_NAME_DESCRIPTION,
  TOOL_CREATE_TEMPLATE_PARAM_SOURCE_DESCRIPTION,
  TOOL_CREATE_TEMPLATE_PARAM_SUMMARY_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_PARAM_EDITS_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_PARAM_FIND_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_PARAM_IMAGES_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_PARAM_REPLACE_DESCRIPTION,
  TOOL_EDIT_TEMPLATE_PARAM_SUMMARY_DESCRIPTION,
  TOOL_KEEP_TEMPLATE_DESCRIPTION,
  TOOL_REJECT_REFERENCE_DESCRIPTION,
  TOOL_REJECT_REFERENCE_PARAM_REASON_DESCRIPTION,
  TOOL_REPLY_DESCRIPTION,
  TOOL_REPLY_PARAM_MESSAGE_DESCRIPTION,
} from "./prompts";

export type EmberTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: false;
};

export function buildEditTools(): EmberTool[] {
  return [
    {
      type: "function",
      name: "edit_template",
      description: TOOL_EDIT_TEMPLATE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          edits: {
            type: "array",
            description: TOOL_EDIT_TEMPLATE_PARAM_EDITS_DESCRIPTION,
            items: {
              type: "object",
              properties: {
                find: {
                  type: "string",
                  description: TOOL_EDIT_TEMPLATE_PARAM_FIND_DESCRIPTION,
                },
                replace: {
                  type: "string",
                  description: TOOL_EDIT_TEMPLATE_PARAM_REPLACE_DESCRIPTION,
                },
              },
              required: ["find", "replace"],
              additionalProperties: false,
            },
          },
          summary: {
            type: "string",
            description: TOOL_EDIT_TEMPLATE_PARAM_SUMMARY_DESCRIPTION,
          },
          images: {
            type: "array",
            description: TOOL_EDIT_TEMPLATE_PARAM_IMAGES_DESCRIPTION,
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                description: { type: "string" },
              },
              required: ["name", "description"],
              additionalProperties: false,
            },
          },
        },
        required: ["edits", "summary"],
        additionalProperties: false,
      },
      strict: false,
    },
    {
      type: "function",
      name: "ask_clarification",
      description: TOOL_ASK_CLARIFICATION_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          question: {
            type: "string",
            description: TOOL_ASK_CLARIFICATION_PARAM_QUESTION_DESCRIPTION,
          },
          options: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            description: TOOL_ASK_CLARIFICATION_PARAM_OPTIONS_DESCRIPTION,
            items: { type: "string" },
          },
        },
        required: ["question"],
        additionalProperties: false,
      },
      strict: false,
    },
    {
      type: "function",
      name: "reply",
      description: TOOL_REPLY_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          message: {
            type: "string",
            description: TOOL_REPLY_PARAM_MESSAGE_DESCRIPTION,
          },
        },
        required: ["message"],
        additionalProperties: false,
      },
      strict: false,
    },
  ];
}

export function buildReferenceTools(): EmberTool[] {
  return [
    {
      type: "function",
      name: "create_template",
      description: TOOL_CREATE_TEMPLATE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          source: {
            type: "string",
            description: TOOL_CREATE_TEMPLATE_PARAM_SOURCE_DESCRIPTION,
          },
          name: {
            type: "string",
            description: TOOL_CREATE_TEMPLATE_PARAM_NAME_DESCRIPTION,
          },
          summary: {
            type: "string",
            description: TOOL_CREATE_TEMPLATE_PARAM_SUMMARY_DESCRIPTION,
          },
          images: {
            type: "array",
            description: TOOL_CREATE_TEMPLATE_PARAM_IMAGES_DESCRIPTION,
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                description: { type: "string" },
              },
              required: ["name", "description"],
              additionalProperties: false,
            },
          },
        },
        required: ["source", "name", "summary"],
        additionalProperties: false,
      },
      strict: false,
    },
    {
      type: "function",
      name: "reject_reference",
      description: TOOL_REJECT_REFERENCE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          reason: {
            type: "string",
            description: TOOL_REJECT_REFERENCE_PARAM_REASON_DESCRIPTION,
          },
        },
        required: ["reason"],
        additionalProperties: false,
      },
      strict: false,
    },
  ];
}

export function buildVisualCheckTools(): EmberTool[] {
  return [
    {
      type: "function",
      name: "edit_template",
      description: TOOL_EDIT_TEMPLATE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          edits: {
            type: "array",
            description: TOOL_EDIT_TEMPLATE_PARAM_EDITS_DESCRIPTION,
            items: {
              type: "object",
              properties: {
                find: {
                  type: "string",
                  description: TOOL_EDIT_TEMPLATE_PARAM_FIND_DESCRIPTION,
                },
                replace: {
                  type: "string",
                  description: TOOL_EDIT_TEMPLATE_PARAM_REPLACE_DESCRIPTION,
                },
              },
              required: ["find", "replace"],
              additionalProperties: false,
            },
          },
          summary: {
            type: "string",
            description: TOOL_EDIT_TEMPLATE_PARAM_SUMMARY_DESCRIPTION,
          },
          images: {
            type: "array",
            description: TOOL_EDIT_TEMPLATE_PARAM_IMAGES_DESCRIPTION,
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                description: { type: "string" },
              },
              required: ["name", "description"],
              additionalProperties: false,
            },
          },
        },
        required: ["edits", "summary"],
        additionalProperties: false,
      },
      strict: false,
    },
    {
      type: "function",
      name: "keep_template",
      description: TOOL_KEEP_TEMPLATE_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false,
      },
      strict: false,
    },
  ];
}
