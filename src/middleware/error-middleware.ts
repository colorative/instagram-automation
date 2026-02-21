import { Request, Response, NextFunction } from 'express';
import { errorHandler, ErrorContext } from '../services/error-handler';
import { AppError, ValidationError, NotFoundError, ExternalApiError } from '../types';
import { logger } from '../utils/logger';

export interface RequestWithContext extends Request {
  requestId?: string;
  userId?: string;
}

/**
 * Express error handling middleware that integrates with the centralized error handler
 */
export const errorMiddleware = async (
  error: Error,
  req: RequestWithContext,
  res: Response,
  next: NextFunction
): Promise<void> => {
  // Create error context from request
  const context: ErrorContext = {
    requestId: req.requestId || generateRequestId(),
    operation: `${req.method} ${req.path}`,
    component: 'web_api',
    metadata: {
      userAgent: req.get('User-Agent'),
      ip: req.ip,
      query: req.query,
      body: sanitizeRequestBody(req.body)
    }
  };

  // Add userId if available
  if (req.userId) {
    context.userId = req.userId;
  }

  try {
    // Handle the error through the centralized error handler
    const result = await errorHandler.handleError(error, context);

    // Determine HTTP status code
    let statusCode = 500;
    if (error instanceof AppError) {
      statusCode = error.statusCode;
    } else if (error instanceof ValidationError) {
      statusCode = 400;
    } else if (error instanceof NotFoundError) {
      statusCode = 404;
    } else if (error instanceof ExternalApiError) {
      statusCode = 502;
    }

    // Create error response
    const errorResponse = {
      error: {
        message: getPublicErrorMessage(error, statusCode),
        code: error instanceof AppError ? error.code : 'INTERNAL_ERROR',
        requestId: context.requestId,
        timestamp: new Date().toISOString()
      }
    };

    // Add additional details in development
    if (process.env.NODE_ENV === 'development') {
      errorResponse.error = {
        ...errorResponse.error,
        ...{
          stack: error.stack,
          originalMessage: error.message,
          category: result.shouldRetry ? 'retryable' : 'non_retryable'
        }
      };
    }

    res.status(statusCode).json(errorResponse);

  } catch (handlingError) {
    // Fallback if error handling itself fails
    logger.error('Error handler failed', {
      originalError: error.message,
      handlingError: handlingError instanceof Error ? handlingError.message : String(handlingError),
      requestId: context.requestId
    });

    res.status(500).json({
      error: {
        message: 'Internal server error',
        code: 'HANDLER_FAILURE',
        requestId: context.requestId,
        timestamp: new Date().toISOString()
      }
    });
  }
};

/**
 * Async error wrapper for route handlers
 */
export const asyncHandler = (fn: Function) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

/**
 * Request ID middleware to add unique identifiers to requests
 */
export const requestIdMiddleware = (
  req: RequestWithContext,
  res: Response,
  next: NextFunction
): void => {
  req.requestId = generateRequestId();
  res.setHeader('X-Request-ID', req.requestId);
  next();
};

/**
 * Generate unique request ID
 */
function generateRequestId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `req_${timestamp}_${random}`;
}

/**
 * Get public-facing error message (hide sensitive details)
 */
function getPublicErrorMessage(error: Error, statusCode: number): string {
  // Return specific messages for known error types
  if (error instanceof ValidationError) {
    return error.message;
  }

  if (error instanceof NotFoundError) {
    return error.message;
  }

  if (error instanceof ExternalApiError) {
    return 'External service temporarily unavailable';
  }

  // Generic messages for different status codes
  switch (statusCode) {
    case 400:
      return 'Bad request';
    case 401:
      return 'Unauthorized';
    case 403:
      return 'Forbidden';
    case 404:
      return 'Not found';
    case 429:
      return 'Too many requests';
    case 502:
      return 'External service error';
    case 503:
      return 'Service temporarily unavailable';
    default:
      return 'Internal server error';
  }
}

/**
 * Sanitize request body for logging (remove sensitive data)
 */
function sanitizeRequestBody(body: any): any {
  if (!body || typeof body !== 'object') {
    return body;
  }

  const sensitiveFields = ['password', 'token', 'apiKey', 'secret', 'authorization'];
  const sanitized = { ...body };

  for (const field of sensitiveFields) {
    if (field in sanitized) {
      sanitized[field] = '[REDACTED]';
    }
  }

  return sanitized;
}

/**
 * Health check error handler for monitoring endpoints
 */
export const healthCheckErrorHandler = async (
  error: Error,
  component: string
): Promise<{ healthy: boolean; error?: string }> => {
  const context: ErrorContext = {
    operation: 'health_check',
    component,
    metadata: { timestamp: new Date().toISOString() }
  };

  try {
    await errorHandler.handleError(error, context);
    return {
      healthy: false,
      error: error.message
    };
  } catch (handlingError) {
    logger.error('Health check error handling failed', {
      component,
      originalError: error.message,
      handlingError: handlingError instanceof Error ? handlingError.message : String(handlingError)
    });

    return {
      healthy: false,
      error: 'Health check failed'
    };
  }
};

/**
 * Job queue error handler for background tasks
 */
export const jobErrorHandler = async (
  error: Error,
  jobType: string,
  jobData: any
): Promise<{ shouldRetry: boolean; delay?: number }> => {
  const context: ErrorContext = {
    operation: `job_${jobType}`,
    component: 'queue_worker',
    metadata: {
      jobType,
      jobData: sanitizeRequestBody(jobData),
      timestamp: new Date().toISOString()
    }
  };

  try {
    const result = await errorHandler.handleError(error, context);
    
    const returnValue: { shouldRetry: boolean; delay?: number } = {
      shouldRetry: result.shouldRetry
    };

    if (result.shouldRetry) {
      returnValue.delay = calculateRetryDelay(jobData.retryCount || 0);
    }

    return returnValue;
  } catch (handlingError) {
    logger.error('Job error handling failed', {
      jobType,
      originalError: error.message,
      handlingError: handlingError instanceof Error ? handlingError.message : String(handlingError)
    });

    return { shouldRetry: false };
  }
};

/**
 * Calculate exponential backoff delay for job retries
 */
function calculateRetryDelay(retryCount: number): number {
  const baseDelay = 1000; // 1 second
  const maxDelay = 300000; // 5 minutes
  const delay = Math.min(baseDelay * Math.pow(2, retryCount), maxDelay);
  const jitter = Math.random() * 1000; // Add up to 1 second of jitter
  return delay + jitter;
}