const jwt = require('jsonwebtoken')

function authenticateCustomer(req, res, next) {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Customer authentication required. Please log in.',
      })
    }

    const token = authHeader.split(' ')[1]
    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'Server authentication configuration error.',
      })
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET)
    if (decoded.role !== 'customer' || !Number.isInteger(decoded.id)) {
      return res.status(403).json({
        success: false,
        message: 'A customer account is required to access this resource.',
      })
    }

    req.customer = { id: decoded.id, email: decoded.email }
    next()
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired customer token. Please log in again.',
    })
  }
}

module.exports = authenticateCustomer
