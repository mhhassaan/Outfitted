/** Plain-words validation messages (ASD-STE100 style): short sentences that start with a capital letter and name the field. */

/** "neededUntil" -> "Needed until", "lines[0].itemModelId" -> "Item model". */
export function fieldLabel(path: string): string {
  const last =
    path
      .split('.')
      .pop()
      ?.replace(/\[\d+\]$/, '') || path;
  const words = last
    .replace(/Ids?$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .trim();
  const text = words || 'value';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const FRAGMENT = /^(must|cannot|can not|is|are|needs|should|has|applies)\b/;

/** A message from a service: add the field name to a fragment ("must be 1 to 60 characters") and start with a capital letter. */
export function plainServiceMessage(field: string, message: string): string {
  const text = message.trim();
  if (!text) return text;
  if (FRAGMENT.test(text)) return `${fieldLabel(field)} ${text}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A message from a class-validator rule that has no custom text. Custom messages pass through unchanged. */
export function plainRuleMessage(field: string, rule: string, message: string, missing: boolean): string {
  const label = fieldLabel(field);
  if (missing) return `${label} is required`;
  const num = (re: RegExp) => {
    const n = message.match(re)?.[1];
    return n ? Number(n).toLocaleString('en-US') : undefined;
  };
  switch (rule) {
    case 'isNotEmpty':
    case 'isDefined':
      return `${label} is required`;
    case 'isString':
      return `${label} must be text`;
    case 'maxLength':
      return `${label} must be ${num(/equal to (\d+) characters/) ?? 'fewer'} characters or less`;
    case 'minLength':
      return `${label} must be at least ${num(/equal to (\d+) characters/) ?? 'more'} characters`;
    case 'isUuid':
      return `${label} is not a valid ID`;
    case 'isInt':
      return `${label} must be a whole number`;
    case 'isNumber':
    case 'isNumberString':
    case 'isDecimal':
      return `${label} must be a number`;
    case 'isBoolean':
      return `${label} must be true or false`;
    case 'isEmail':
      return `${label} must be an email address`;
    case 'isIso8601':
    case 'isDateString':
    case 'isDate':
      return `${label} must be a date and time`;
    case 'isArray':
      return `${label} must be a list`;
    case 'arrayNotEmpty':
    case 'arrayMinSize':
      return `${label} must have at least one item`;
    case 'arrayMaxSize':
      return `${label} has too many items`;
    case 'isIn':
    case 'isEnum':
      return `${label} has a value that is not allowed`;
    case 'min':
      return `${label} is too small`;
    case 'max':
      return `${label} is too large`;
    case 'matches':
      return `${label} is not in the correct format`;
    case 'whitelistValidation':
      return `${label} is not allowed`;
    case 'isObject':
    case 'isNotEmptyObject':
      return `${label} is not valid`;
    default:
      return plainServiceMessage(field, message.startsWith(`${field.split('.').pop()} `) ? message.slice(field.split('.').pop()!.length + 1) : message);
  }
}
