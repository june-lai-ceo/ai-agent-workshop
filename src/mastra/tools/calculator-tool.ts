import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

export const calculatorTool = createTool({
  id: 'calculate',
  description: 'Performs mathematical calculations and evaluates mathematical expressions. Supports basic arithmetic operations (addition, subtraction, multiplication, division), exponentiation, square roots, and common mathematical functions.',
  inputSchema: z.object({
    expression: z.string().describe('The mathematical expression to evaluate (e.g., "2 + 2", "sqrt(16)", "10 * 5 + 3")'),
  }),
  outputSchema: z.object({
    result: z.number(),
    expression: z.string(),
  }),
  execute: async ({ context }) => {
    return calculate(context.expression);
  },
});

function calculate(expression: string): { result: number; expression: string } {
  try {
    // Clean the expression
    const cleanExpression = expression.trim();

    // Replace common mathematical notations
    let processedExpression = cleanExpression
      .replace(/\^/g, '**')  // Convert ^ to ** for exponentiation
      .replace(/×/g, '*')    // Replace × with *
      .replace(/÷/g, '/')    // Replace ÷ with /
      .replace(/sqrt\(([^)]+)\)/g, 'Math.sqrt($1)')  // Handle sqrt
      .replace(/pow\(([^,]+),\s*([^)]+)\)/g, 'Math.pow($1, $2)')  // Handle pow
      .replace(/abs\(([^)]+)\)/g, 'Math.abs($1)')  // Handle abs
      .replace(/floor\(([^)]+)\)/g, 'Math.floor($1)')  // Handle floor
      .replace(/ceil\(([^)]+)\)/g, 'Math.ceil($1)')  // Handle ceil
      .replace(/round\(([^)]+)\)/g, 'Math.round($1)')  // Handle round
      .replace(/sin\(([^)]+)\)/g, 'Math.sin($1)')  // Handle sin
      .replace(/cos\(([^)]+)\)/g, 'Math.cos($1)')  // Handle cos
      .replace(/tan\(([^)]+)\)/g, 'Math.tan($1)')  // Handle tan
      .replace(/log\(([^)]+)\)/g, 'Math.log($1)')  // Handle natural log
      .replace(/ln\(([^)]+)\)/g, 'Math.log($1)')  // Handle ln (natural log)
      .replace(/log10\(([^)]+)\)/g, 'Math.log10($1)')  // Handle log base 10
      .replace(/exp\(([^)]+)\)/g, 'Math.exp($1)')  // Handle exp
      .replace(/pi/gi, 'Math.PI')  // Replace pi with Math.PI
      .replace(/e(?!\d)/gi, 'Math.E');  // Replace e with Math.E (but not in numbers like 1e5)

    // Validate that the expression only contains allowed characters
    const allowedPattern = /^[\d+\-*/(). \t\nMath.a-zA-Z_]+$/;
    if (!allowedPattern.test(processedExpression)) {
      throw new Error('Expression contains invalid characters');
    }

    // Use Function constructor for safer evaluation than eval
    // This still evaluates code, but in a more controlled way
    const result = new Function(`'use strict'; return (${processedExpression})`)();

    // Validate the result is a number
    if (typeof result !== 'number' || !isFinite(result)) {
      throw new Error('Expression did not evaluate to a valid number');
    }

    return {
      result: result,
      expression: cleanExpression,
    };
  } catch (error) {
    throw new Error(`Failed to calculate expression: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}
