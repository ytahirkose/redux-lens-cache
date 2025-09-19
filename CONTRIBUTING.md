# Contributing to react-lens-cache

Thank you for your interest in contributing to react-lens-cache! This document provides guidelines and information for contributors.

## 🚀 Getting Started

### Prerequisites

- Node.js 18+ 
- npm, yarn, or pnpm
- Git

### Development Setup

1. **Fork and clone the repository**
   ```bash
   git clone https://github.com/your-username/redux-lens-cache.git
   cd redux-lens-cache
   ```

2. **Install dependencies**
   ```bash
   npm install
   # or
   yarn install
   # or
   pnpm install
   ```

3. **Start development**
   ```bash
   npm run dev
   ```

4. **Run tests**
   ```bash
   npm run test
   ```

5. **Build the library**
   ```bash
   npm run build
   ```

## 📝 How to Contribute

### Reporting Issues

- Use the GitHub issue tracker
- Provide a clear description of the problem
- Include steps to reproduce
- Specify your environment (Node.js version, React version, etc.)

### Suggesting Features

- Use the GitHub issue tracker with the "enhancement" label
- Describe the feature and its benefits
- Provide use cases and examples

### Code Contributions

1. **Create a feature branch**
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes**
   - Follow the existing code style
   - Add tests for new functionality
   - Update documentation if needed

3. **Test your changes**
   ```bash
   npm run test
   npm run build
   ```

4. **Commit your changes**
   ```bash
   git commit -m "feat: add your feature"
   ```

5. **Push and create a pull request**
   ```bash
   git push origin feature/your-feature-name
   ```

## 🎯 Development Guidelines

### Code Style

- Use TypeScript for all new code
- Follow the existing naming conventions
- Use meaningful variable and function names
- Add JSDoc comments for public APIs

### Testing

- Write tests for new features
- Ensure all tests pass
- Test both positive and negative cases
- Include performance tests for optimization features

### Documentation

- Update README.md for new features
- Add examples for new APIs
- Update CHANGELOG.md for significant changes
- Keep documentation clear and concise

## 🏗️ Project Structure

```
redux-lens-cache/
├── lib/                    # Main library code
│   ├── src/
│   │   ├── core/          # Core utilities
│   │   ├── react/         # React hooks and components
│   │   ├── redux/         # Redux enhancers
│   │   └── transition/    # React 18 transition helpers
│   ├── package.json
│   └── README.md
├── examples/              # Example applications
│   └── rtk-app/          # Redux Toolkit example
├── .github/              # GitHub workflows
└── docs/                 # Additional documentation
```

## 🐛 Bug Reports

When reporting bugs, please include:

1. **Environment information**
   - Node.js version
   - React version
   - Redux version
   - Browser (if applicable)

2. **Steps to reproduce**
   - Clear, numbered steps
   - Minimal code example
   - Expected vs actual behavior

3. **Additional context**
   - Screenshots (if applicable)
   - Console errors
   - Network requests (if applicable)

## 💡 Feature Requests

When suggesting features, please include:

1. **Problem description**
   - What problem does this solve?
   - Why is it important?

2. **Proposed solution**
   - How should it work?
   - Any implementation ideas?

3. **Use cases**
   - Real-world examples
   - Code examples

## 📋 Pull Request Process

1. **Fork the repository**
2. **Create a feature branch**
3. **Make your changes**
4. **Add tests**
5. **Update documentation**
6. **Submit a pull request**

### Pull Request Guidelines

- Use clear, descriptive titles
- Reference related issues
- Include screenshots for UI changes
- Ensure all CI checks pass
- Request review from maintainers

## 🏷️ Release Process

1. **Update version in package.json**
2. **Update CHANGELOG.md**
3. **Create a release tag**
4. **Publish to NPM**

## 📞 Getting Help

- **GitHub Issues**: For bugs and feature requests
- **Discussions**: For questions and general discussion
- **Email**: ytahirkose@gmail.com

## 📄 License

By contributing to react-lens-cache, you agree that your contributions will be licensed under the MIT License.

## 🙏 Recognition

Contributors will be recognized in:
- README.md contributors section
- Release notes
- GitHub contributors page

Thank you for contributing to react-lens-cache! 🚀
