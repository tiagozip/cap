require_relative "lib/cap/gate/version"

Gem::Specification.new do |s|
  s.name = "cap-gate"
  s.version = Cap::Gate::VERSION
  s.summary = "Rack middleware for Cap Gate"
  s.authors = ["Cap"]
  s.license = "Apache-2.0"
  s.homepage = "https://trycap.dev"
  s.files = Dir["lib/**/*.rb", "README.md"]
  s.require_paths = ["lib"]
  s.required_ruby_version = ">= 3.0"
  s.add_dependency "logger", ">= 1.4"
  s.add_dependency "rack", ">= 2.2"
end
